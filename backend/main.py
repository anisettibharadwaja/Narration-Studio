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
    logger.info(f"[TASK_STARTED] Background generation task started for job {job_id}")
    job_dir = os.path.join(OUTPUT_DIR, job_id)
    os.makedirs(job_dir, exist_ok=True)
    
    async def run_processing():
        logger.info(f"[CLEAN_TEXT_START] Cleaning input text for job {job_id}")
        text = clean_text(request.text)
        logger.info(f"[CLEAN_TEXT_DONE] Text cleaned for job {job_id}")
        
        logger.info(f"[CHUNKING_START] Splitting text into segments for job {job_id}")
        chunks = split_text(text)
        logger.info(f"[CHUNKING_DONE] Created {len(chunks)} chunks for job {job_id}")
        
        chunk_files = []
        
        # 1. Generate audio for each chunk
        for i, chunk in enumerate(chunks):
            chunk_file = os.path.join(job_dir, f"chunk_{i}.mp3")
            logger.info(f"[TTS_GEN_START] Processing chunk {i+1}/{len(chunks)} for job {job_id}")
            
            communicate = edge_tts.Communicate(
                chunk, 
                request.voice, 
                rate=request.speed, 
                pitch=request.pitch
            )
            
            try:
                # Add a timeout to prevent edge-tts from hanging forever
                await asyncio.wait_for(communicate.save(chunk_file), timeout=60.0)
                logger.info(f"[TTS_GEN_SAVE] Chunk {i+1} saved for job {job_id}")
            except asyncio.TimeoutError:
                logger.error(f"[TTS_GEN_TIMEOUT] TTS generation timed out on chunk {i+1} for job {job_id}")
                raise Exception("TTS generation timed out")
                
            chunk_files.append(chunk_file)
            
        # 2. Merge using ffmpeg with re-encoding for safety
        logger.info(f"[FFMPEG_START] Starting audio merge for job {job_id}")
        final_output = os.path.join(OUTPUT_DIR, f"{job_id}.mp3")
        concat_file = os.path.join(job_dir, "concat.txt")
        
        with open(concat_file, "w") as f:
            for cf in chunk_files:
                abs_cf = os.path.abspath(cf)
                f.write(f"file '{abs_cf}'\n")
                
        cmd = [
            "ffmpeg", "-y", "-f", "concat", "-safe", "0", 
            "-i", concat_file, "-c:a", "libmp3lame", "-q:a", "2", 
            final_output
        ]
        
        try:
            # Use subprocess.run with timeout (60 seconds)
            process = subprocess.run(cmd, capture_output=True, timeout=60)
            if process.returncode != 0:
                error_msg = process.stderr.decode()
                logger.error(f"[FFMPEG_ERROR] FFmpeg Merge Error for job {job_id}: {error_msg}")
                raise Exception("Audio assembly failed")
            logger.info(f"[FFMPEG_DONE] Audio merge completed for job {job_id}")
        except subprocess.TimeoutExpired:
            logger.error(f"[FFMPEG_TIMEOUT] Audio merge timed out for job {job_id}")
            raise Exception("Audio merge timed out")
            
        # 3. Update Firestore on Success
        if db:
            logger.info(f"[FIRESTORE_SUCCESS_START] Updating job status to completed for {request.firestore_id}")
            job_ref = db.collection("jobs").document(request.firestore_id)
            job_ref.update({
                "status": "completed",
                "audioUrl": f"/api/download/{job_id}",
                "completedAt": firestore.SERVER_TIMESTAMP
            })
            logger.info(f"[FIRESTORE_SUCCESS_DONE] Firestore updated successfully for {request.firestore_id}")

    try:
        # Wrap the whole processing in a 180s overall timeout
        await asyncio.wait_for(run_processing(), timeout=180.0)
        logger.info(f"[JOB_FINISHED] Job {job_id} task finished successfully.")

    except asyncio.TimeoutError:
        error_msg = "Narration job exceeded maximum processing time"
        logger.error(f"[OVERALL_TIMEOUT] Job {job_id} timed out after 180 seconds")
        if db:
            try:
                job_ref = db.collection("jobs").document(request.firestore_id)
                job_ref.update({
                    "status": "failed",
                    "error": error_msg
                })
            except Exception as fe:
                logger.error(f"[FIRESTORE_FAIL_UPDATE_ERROR] Failed to update Firestore with timeout status: {fe}")
    except Exception as e:
        error_msg = str(e)
        logger.error(f"[JOB_CRASHED] Job {job_id} failed: {error_msg}")
        if db:
            try:
                job_ref = db.collection("jobs").document(request.firestore_id)
                job_ref.update({
                    "status": "failed",
                    "error": error_msg
                })
            except Exception as fe:
                logger.error(f"[FIRESTORE_FAIL_UPDATE_ERROR] Failed to update Firestore with error status: {fe}")
    finally:
        # Cleanup temporary chunks
        if os.path.exists(job_dir):
            shutil.rmtree(job_dir)
            logger.info(f"[CLEANUP] Deleted temporary directory {job_dir}")

@app.post("/api/generate")
async def generate_narration(request: NarrationRequest, background_tasks: BackgroundTasks):
    job_id = str(uuid.uuid4())
    logger.info(f"[REQUEST_RECEIVED] New generation request for doc {request.firestore_id}. Assigned job_id: {job_id}")
    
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
