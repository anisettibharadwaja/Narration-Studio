import os
import asyncio
import edge_tts
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uuid
import subprocess
import shutil
import firebase_admin
from firebase_admin import credentials, firestore

# Initialize Firebase Admin
# In production, you would use a service account JSON file.
# For Render, you can set the FIREBASE_SERVICE_ACCOUNT env var.
try:
    cred = credentials.ApplicationDefault()
    firebase_admin.initialize_app(cred)
except Exception as e:
    print(f"Warning: Firebase Admin not initialized with ApplicationDefault: {e}")
    # You should provide a service account file for external hosting
    # cred = credentials.Certificate("path/to/service-account.json")
    # firebase_admin.initialize_app(cred)

db = firestore.client()

app = FastAPI()

# Enable CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

OUTPUT_DIR = "outputs"
os.makedirs(OUTPUT_DIR, exist_ok=True)

class NarrationRequest(BaseModel):
    text: str
    voice: str = "en-GB-RyanNeural"
    speed: str = "+0%"
    pitch: str = "+0Hz"

def clean_text(text: str) -> str:
    # Basic cleaning
    return text.strip()

def split_text(text: str, chunk_size: int = 800) -> list:
    words = text.split()
    chunks = []
    current_chunk = []
    current_len = 0
    
    for word in words:
        if current_len + len(word) > chunk_size:
            chunks.append(" ".join(current_chunk))
            current_chunk = [word]
            current_len = len(word)
        else:
            current_chunk.append(word)
            current_len += len(word) + 1
            
    if current_chunk:
        chunks.append(" ".join(current_chunk))
        
    return chunks

async def generate_narration(job_id: str, request: NarrationRequest, firestore_id: str):
    try:
        text = clean_text(request.text)
        if not text:
            raise ValueError("Empty text")
            
        chunks = split_text(text)
        chunk_files = []
        
        job_dir = os.path.join(OUTPUT_DIR, job_id)
        os.makedirs(job_dir, exist_ok=True)
        
        for i, chunk in enumerate(chunks):
            chunk_file = os.path.join(job_dir, f"chunk_{i}.mp3")
            communicate = edge_tts.Communicate(chunk, request.voice, rate=request.speed, pitch=request.pitch)
            await communicate.save(chunk_file)
            chunk_files.append(chunk_file)
            
        # Merge using ffmpeg
        final_output = os.path.join(OUTPUT_DIR, f"{job_id}.mp3")
        
        # Create concat list for ffmpeg
        concat_file = os.path.join(job_dir, "concat.txt")
        with open(concat_file, "w") as f:
            for cf in chunk_files:
                f.write(f"file '{cf}'\n")
                
        # Run ffmpeg
        cmd = [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0", 
            "-i", concat_file, "-c", "copy", final_output
        ]
        
        process = subprocess.run(cmd, capture_output=True)
        if process.returncode != 0:
            print(f"FFmpeg Error: {process.stderr.decode()}")
            raise Exception("FFmpeg merging failed")
            
        # Cleanup job dir
        shutil.rmtree(job_dir)
        
        # Update Firestore
        job_ref = db.collection("jobs").document(firestore_id)
        job_ref.update({
            "status": "completed",
            "audioUrl": f"/download/{job_id}", # In production, upload to Firebase Storage and use real URL
            "updatedAt": firestore.SERVER_TIMESTAMP
        })
        
        print(f"Job {job_id} completed successfully")
        
    except Exception as e:
        print(f"Job {job_id} failed: {str(e)}")
        try:
            job_ref = db.collection("jobs").document(firestore_id)
            job_ref.update({"status": "failed"})
        except:
            pass

@app.post("/generate")
async def generate(request: NarrationRequest, background_tasks: BackgroundTasks, firestore_id: str = None):
    if not request.text:
        raise HTTPException(status_code=400, detail="Text is required")
    
    if not firestore_id:
        raise HTTPException(status_code=400, detail="Firestore ID is required")
        
    job_id = str(uuid.uuid4())
    background_tasks.add_task(generate_narration, job_id, request, firestore_id)
    
    return {"job_id": job_id, "status": "processing"}

@app.get("/download/{job_id}")
async def download(job_id: str):
    file_path = os.path.join(OUTPUT_DIR, f"{job_id}.mp3")
    if os.path.exists(file_path):
        return FileResponse(file_path, media_type="audio/mpeg", filename=f"narration_{job_id}.mp3")
    raise HTTPException(status_code=404, detail="File not found or still processing")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 3000))
    uvicorn.run(app, host="0.0.0.0", port=port)
