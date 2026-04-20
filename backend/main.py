import os
import asyncio
import edge_tts
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import uuid
import subprocess
import shutil
import json
import logging
import firebase_admin
from firebase_admin import credentials, firestore

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Initialize Firebase Admin reliably
def init_firebase():
    if firebase_admin._apps:
        return firestore.client()
        
    try:
        # 1. Try FIREBASE_SERVICE_ACCOUNT env var (best for production/Render)
        service_account_env = os.environ.get("FIREBASE_SERVICE_ACCOUNT")
        if service_account_env:
            logger.info("Initializing Firebase with service account from environment variable.")
            info = json.loads(service_account_env)
            cred = credentials.Certificate(info)
            firebase_admin.initialize_app(cred)
        else:
            # 2. Try Application Default Credentials (ADC)
            logger.info("Attempting initialization with Application Default Credentials.")
            try:
                cred = credentials.ApplicationDefault()
                firebase_admin.initialize_app(cred)
            except Exception:
                logger.warning("ADC initialization failed. Continuing without Firebase Admin.")
                return None
    except Exception as e:
        logger.error(f"Critical error during Firebase initialization: {e}")
        return None
        
    return firestore.client()

db = init_firebase()

app = FastAPI(title="Narration Studio API")

# Enable CORS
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
    text: str = Field(..., min_length=1)
    voice: str = "en-GB-RyanNeural"
    speed: str = "+0%"
    pitch: str = "+0Hz"
    firestore_id: str = Field(..., description="The document ID in Firestore to update")

def clean_text(text: str) -> str:
    return text.strip()

def split_text(text: str, chunk_size: int = 850) -> list:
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

async def process_narration_task(job_id: str, request: NarrationRequest):
    job_dir = os.path.join(OUTPUT_DIR, job_id)
    os.makedirs(job_dir, exist_ok=True)
    
    try:
        logger.info(f"[JOB_START] Processing job {job_id} for firestore_id {request.firestore_id}")
        
        logger.info(f"[CLEAN_TEXT] Cleaning input text for job {job_id}")
        text = clean_text(request.text)
        
        logger.info(f"[SPLIT_TEXT] Creating chunks for job {job_id}")
        chunks = split_text(text)
        logger.info(f"[SPLIT_TEXT] Created {len(chunks)} chunks for job {job_id}")
        
        chunk_files = []
        
        # 1. Generate audio for each chunk
        for i, chunk in enumerate(chunks):
            chunk_file = os.path.join(job_dir, f"chunk_{i}.mp3")
            logger.info(f"[TTS_GEN] Starting generation for chunk {i+1}/{len(chunks)} in job {job_id}")
            
            communicate = edge_tts.Communicate(
                chunk, 
                request.voice, 
                rate=request.speed, 
                pitch=request.pitch
            )
            
            try:
                # Add a timeout to prevent edge-tts from hanging forever
                await asyncio.wait_for(communicate.save(chunk_file), timeout=60.0)
                logger.info(f"[TTS_SAVED] Saved chunk {i+1} to {chunk_file}")
            except asyncio.TimeoutError:
                logger.error(f"[TTS_TIMEOUT] Generation timed out for chunk {i+1} in job {job_id}")
                raise Exception(f"Vocal synthesis timed out on chunk {i+1}")
                
            chunk_files.append(chunk_file)
            
        # 2. Merge using ffmpeg with re-encoding for safety
        logger.info(f"[FFMPEG_START] Merging {len(chunk_files)} audio chunks for job {job_id}")
        final_output = os.path.join(OUTPUT_DIR, f"{job_id}.mp3")
        concat_file = os.path.join(job_dir, "concat.txt")
        
        with open(concat_file, "w") as f:
            for cf in chunk_files:
                abs_cf = os.path.abspath(cf)
                f.write(f"file '{abs_cf}'\n")
                
        # ffmpeg -y -f concat -safe 0 -i concat.txt -c:a libmp3lame -q:a 2 final.mp3
        cmd = [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0", 
            "-i", concat_file, "-c:a", "libmp3lame", "-q:a", "2", 
            final_output
        ]
        
        try:
            # Use subprocess.run with timeout (seconds)
            process = subprocess.run(cmd, capture_output=True, timeout=120)
            if process.returncode != 0:
                error_msg = process.stderr.decode()
                logger.error(f"[FFMPEG_ERROR] FFmpeg Merge Error for job {job_id}: {error_msg}")
                raise Exception("Audio merging failed during re-encoding")
            logger.info(f"[FFMPEG_SUCCESS] Successfully merged audio for job {job_id}")
        except subprocess.TimeoutExpired:
            logger.error(f"[FFMPEG_TIMEOUT] FFmpeg merge timed out for job {job_id}")
            raise Exception("Audio assembly timed out (FFmpeg stage)")
            
        # 3. Update Firestore on Success
        if db:
            logger.info(f"[FIRESTORE_UPDATE_START] Updating status to completed for doc {request.firestore_id}")
            job_ref = db.collection("jobs").document(request.firestore_id)
            job_ref.update({
                "status": "completed",
                "audioUrl": f"/api/download/{job_id}",
                "completedAt": firestore.SERVER_TIMESTAMP
            })
            logger.info(f"[FIRESTORE_UPDATE_DONE] Successfully updated Firestore doc {request.firestore_id}")
            
        logger.info(f"[JOB_COMPLETE] Job {job_id} task finished successfully.")

    except Exception as e:
        logger.error(f"[JOB_FAILED] Job {job_id} crashed: {str(e)}")
        if db:
            try:
                job_ref = db.collection("jobs").document(request.firestore_id)
                job_ref.update({
                    "status": "failed",
                    "error": str(e)
                })
            except Exception as fe:
                logger.error(f"[FIRESTORE_FAIL_ERROR] Failed to mark job as failed in Firestore: {fe}")
    finally:
        # Cleanup temporary chunks
        if os.path.exists(job_dir):
            shutil.rmtree(job_dir)
            logger.info(f"[CLEANUP] Deleted temporary directory {job_dir}")

@app.post("/api/generate")
async def generate_narration(request: NarrationRequest, background_tasks: BackgroundTasks):
    job_id = str(uuid.uuid4())
    logger.info(f"Received generation request. Assigning job_id: {job_id}")
    
    # Start background processing
    background_tasks.add_task(process_narration_task, job_id, request)
    
    return {
        "job_id": job_id,
        "status": "processing",
        "message": "Narration generation started."
    }

@app.get("/api/download/{job_id}")
async def download_narration(job_id: str):
    file_path = os.path.join(OUTPUT_DIR, f"{job_id}.mp3")
    if os.path.exists(file_path):
        return FileResponse(
            file_path, 
            media_type="audio/mpeg", 
            filename=f"narration_{job_id}.mp3"
        )
    raise HTTPException(status_code=404, detail="Audio file not found or still processing.")

@app.get("/api/health")
async def health_check():
    return {"status": "ok", "firebase": "connected" if db else "disconnected"}

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 3000))
    uvicorn.run(app, host="0.0.0.0", port=port)
