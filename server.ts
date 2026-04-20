import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { spawn } from 'child_process';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;
  const BACKEND_PORT = 8000;

  // 1. Start Python Backend in background (Internal)
  // We check if python exists and start backend/main.py
  // In the real preview environment, we use 'python3'
  console.log('Starting Python backend on port 8000...');
  const pythonProcess = spawn('python3', [
    path.join(__dirname, 'backend', 'main.py')
  ], {
    env: { ...process.env, PORT: BACKEND_PORT.toString() },
    stdio: 'inherit'
  });

  pythonProcess.on('error', (err) => {
    console.error('Failed to start Python backend:', err);
  });

  // 2. Proxy API requests to the real FastAPI backend
  app.use('/api', createProxyMiddleware({
    target: `http://127.0.0.1:${BACKEND_PORT}`,
    changeOrigin: true,
    on: {
      error: (err, req, res) => {
        console.error('Proxy Error:', err);
        // @ts-ignore
        res.status(502).json({ error: 'Backend is starting up or unavailable.' });
      }
    }
  }));

  // 3. Vite integration (Serving React app)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // In production (Render fallback), serve static dist
    const distPath = path.join(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Preview server ready at http://localhost:${PORT}`);
    console.log(`Proxying /api Requests to http://localhost:${BACKEND_PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Error starting server:', err);
});
