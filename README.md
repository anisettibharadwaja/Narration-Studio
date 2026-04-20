# Narration Studio

A complete, production-ready web application for generating high-quality AI narration for stories and novels.

## Features

- **Text Input**: Paste text or upload `.txt` files.
- **Voice Customization**: Choose between various high-quality neural voices (Ryan, Thomas, etc.).
- **Speed & Pitch Control**: Fine-tune the narration to your liking.
- **Background Processing**: Handles large texts by splitting them into manageable chunks.
- **History**: Keep track of your past narration jobs (synced with Firebase).
- **Downloads**: Download the generated MP3 files directly to your device.

## Tech Stack

- **Frontend**: React (TypeScript), Tailwind CSS, Framer Motion, shadcn/ui.
- **Backend**: Python (FastAPI), edge-tts, FFmpeg.
- **Database**: Firebase (Firestore).
- **Deployment**: Dockerized for Render or any cloud provider.

## Local Development (Frontend + Simulated Backend)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure Firebase**:
   Ensure `firebase-applet-config.json` is present in the root with your project credentials.

3. **Start the development server**:
   ```bash
   npm run dev
   ```

## Local Development (Python Backend)

1. **Navigate to the backend folder**:
   ```bash
   cd backend
   ```

2. **Install requirements**:
   ```bash
   pip install -r requirements.txt
   ```

3. **Install FFmpeg**:
   Ensure `ffmpeg` is installed on your system and available in your PATH.

4. **Run the server**:
   ```bash
   python main.py
   ```

## Deployment on Render

1. **New Web Service**: Connect your GitHub repository to Render.
2. **Environment**: Select `Docker`.
3. **Build Context**: Set to `backend/` if the Dockerfile is inside, or root if you prefer.
4. **Environment Variables**:
   - `PORT`: 3000
5. **Auto-deploy**: Render will automatically build the image using the provided `Dockerfile`.

## License

SPDX-License-Identifier: Apache-2.0
