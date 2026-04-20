import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { spawn } from 'child_process';
import { v4 as uuidv4 } from 'uuid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.post('/api/generate', async (req, res) => {
    const { text, voice, speed, pitch, firestore_id } = req.body;

    if (!text) {
      return res.status(400).json({ error: 'Text is required' });
    }

    const jobId = uuidv4();
    console.log(`Starting narration job: ${jobId} for ID ${firestore_id}`);

    // In the real production backend (backend/main.py), it will:
    // 1. Split text into chunks
    // 2. Generate chunks via edge-tts
    // 3. Merge chunks via ffmpeg
    // 4. Update Firestore with 'completed' status and audioUrl

    // For the preview, we return immediately.
    // The user can deploy the backend/ folder to Render for full functionality.
    res.json({ job_id: jobId, status: 'processing' });
  });

  // Serve generated files
  app.use('/outputs', express.static(path.join(__dirname, 'public', 'outputs')));

  // Vite integration
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error starting server:', err);
});
