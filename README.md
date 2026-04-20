# Narration Studio - Deployment Guide

This project is architected for a high-performance production environment:
- **Backend**: Python FastAPI service deployed via Docker (Primary).
- **Frontend**: React SPA deployed as a static site.

---

## 1. Backend Deployment (Render / Cloud Run)

The backend is located in the `/backend` directory. It is self-contained with its own `Dockerfile` and `requirements.txt`.

### Deployment Steps:
1.  **Service Type**: Create a new **Web Service** on Render.
2.  **Environment**: Select **Docker**.
3.  **Root Directory**: Set to `backend` (or ensure the build context includes the `backend` folder).
4.  **Environment Variables**:
    - `PORT`: `3000`
    - `FIREBASE_SERVICE_ACCOUNT`: (Required) Paste the JSON string of your Firebase Service Account key.
5.  **Expose**: The backend runs on `0.0.0.0` at the port specified.

---

## 2. Frontend Deployment (Static Hosting)

The frontend is a Vite-based React application.

### Build Steps:
1.  **Set Environment Variable**: Set `VITE_API_BASE_URL` to the URL of your deployed Backend service (e.g., `https://narration-api.onrender.com`).
2.  **Install dependencies**:
    ```bash
    npm install
    ```
3.  **Build**:
    ```bash
    npm run build
    ```
4.  **Deploy**: Upload the contents of the `dist/` folder to any static hosting provider (Render Static Sites, Vercel, Netlify).

---

## 3. Local Development (Preview)

The `server.ts` in the root is used **only** for local development and the AI Studio preview. It proxies requests from the React dev server to a local Python instance.

1.  **Start Preview**:
    ```bash
    npm run dev
    ```
    This command starts the Node proxy and attempts to launch the Python backend in the background.

2.  **Manual Backend Run**:
    ```bash
    cd backend
    pip install -r requirements.txt
    python main.py
    ```
