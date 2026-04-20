import { useState, useEffect } from 'react';
import { db, auth, NarrationJob, signInWithGoogle, logout } from './lib/firebase';
import { collection, query, where, orderBy, onSnapshot, addDoc, Timestamp, doc, updateDoc } from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { 
  Mic2, 
  History, 
  Settings2, 
  Download, 
  Upload, 
  LogIn, 
  LogOut,
  Loader2,
  FileAudio,
  AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import axios from 'axios';

// API Configuration
// Points to our local preview proxy or production Render URL
const API_BASE = import.meta.env.VITE_API_BASE_URL || 'https://narration-studio.onrender.com';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [voice, setVoice] = useState('en-GB-RyanNeural');
  const [speed, setSpeed] = useState([0]); // percentage
  const [pitch, setPitch] = useState([0]); // Hz
  const [isGenerating, setIsGenerating] = useState(false);
  const [history, setHistory] = useState<NarrationJob[]>([]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) {
      setHistory([]);
      return;
    }

    const q = query(
      collection(db, 'jobs'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const jobs = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as NarrationJob[];
      setHistory(jobs);
    }, (error) => {
      console.error("Firestore history error:", error);
      toast.error("Failed to load history.");
    });

    return unsubscribe;
  }, [user]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type !== 'text/plain' && !file.name.endsWith('.txt')) {
      toast.error('Only .txt files are supported');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setText(content);
      toast.success('Text loaded from file');
    };
    reader.onerror = () => toast.error('Failed to read file');
    reader.readAsText(file);
  };

  const handleGenerate = async () => {
    if (!user) {
      toast.error('Please sign in to continue');
      return;
    }

    if (!text.trim()) {
      toast.error('Please enter content to narrate');
      return;
    }

    setIsGenerating(true);
    const speedStr = `${speed[0] >= 0 ? '+' : ''}${speed[0]}%`;
    const pitchStr = `${pitch[0] >= 0 ? '+' : ''}${pitch[0]}Hz`;

    let currentJobId: string | null = null;

    try {
      // 1. Register job in Firestore
      const jobRef = await addDoc(collection(db, 'jobs'), {
        userId: user.uid,
        textPreview: text.substring(0, 100).replace(/\r?\n/g, ' ') + (text.length > 100 ? '...' : ''),
        voice,
        speed: speedStr,
        pitch: pitchStr,
        status: 'processing',
        createdAt: Timestamp.now(),
      });
      
      currentJobId = jobRef.id;

      // 2. Trigger real backend generation
      await axios.post(`${API_BASE}/api/generate`, {
        text,
        voice,
        speed: speedStr,
        pitch: pitchStr,
        firestore_id: currentJobId
      });

      toast.success('Narration started! Check history for progress.');
    } catch (error) {
      console.error("Generation error:", error);
      
      // Cleanup: Mark job as failed in Firestore so it doesn't stay 'processing'
      if (currentJobId) {
        try {
          await updateDoc(doc(db, 'jobs', currentJobId), {
            status: 'failed',
            error: 'Failed to start generation'
          });
        } catch (dbError) {
          console.error("Failed to update status to failed:", dbError);
        }
      }

      toast.error('Could not start narration. Verify backend connection.');
    } finally {
      setIsGenerating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <motion.div 
          initial={{ opacity: 0 }} 
          animate={{ opacity: 1 }}
          className="flex flex-col items-center gap-4"
        >
          <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
          <p className="text-sm font-medium text-slate-500">Initializing Narration Studio...</p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFDFD] text-slate-900 font-sans selection:bg-slate-200">
      <Toaster position="bottom-right" richColors />
      
      {/* Header */}
      <header className="border-b border-slate-100 bg-white/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-slate-900 rounded-xl flex items-center justify-center shadow-lg shadow-slate-100">
              <Mic2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-lg tracking-tight block leading-none">Narration Studio</span>
              <span className="text-[10px] uppercase font-bold text-slate-400 tracking-widest mt-1 block">Professional TTS</span>
            </div>
          </div>

          <div>
            {!user ? (
              <Button size="sm" onClick={signInWithGoogle} className="gap-2 bg-slate-900 hover:bg-slate-800">
                <LogIn className="w-4 h-4" />
                Sign In
              </Button>
            ) : (
              <div className="flex items-center gap-4">
                <span className="text-sm font-medium text-slate-600 hidden sm:inline">{user.displayName}</span>
                <Button variant="ghost" size="icon" onClick={logout} className="rounded-full hover:bg-slate-100">
                  <LogOut className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          
          {/* Main Workspace */}
          <div className="lg:col-span-2 space-y-6">
            <Card className="border-slate-100 shadow-sm border-none bg-white">
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-xl font-bold tracking-tight">Story Content</CardTitle>
                    <CardDescription className="text-slate-500">Paste your content or import a story</CardDescription>
                  </div>
                  <label className="cursor-pointer group">
                    <input type="file" className="hidden" accept=".txt" onChange={handleFileUpload} />
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-500 group-hover:text-slate-900 transition-colors bg-slate-50 py-1.5 px-3 rounded-lg border border-slate-100">
                      <Upload className="w-4 h-4" />
                      Import .txt
                    </div>
                  </label>
                </div>
              </CardHeader>
              <CardContent>
                <Textarea 
                  placeholder="Paste your story here or upload a script..." 
                  className="min-h-[450px] text-lg leading-relaxed resize-none border-none focus-visible:ring-0 p-0 placeholder:text-slate-200"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </CardContent>
              <div className="px-6 pb-6 pt-2 flex justify-between items-center border-t border-slate-50 mt-4">
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Metrics</span>
                  <span className="text-xs font-mono text-slate-600">
                    {text.length.toLocaleString()} characters | ~{Math.ceil(text.length / 5.5).toLocaleString()} words
                  </span>
                </div>
                <Button 
                  onClick={handleGenerate} 
                  disabled={isGenerating || !text.trim()} 
                  className="bg-slate-900 hover:bg-slate-800 text-white px-10 h-10 rounded-xl shadow-md transition-all active:scale-95 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Starting...
                    </>
                  ) : (
                    <>
                      <FileAudio className="w-4 h-4 mr-2" />
                      Generate Narration
                    </>
                  )}
                </Button>
              </div>
            </Card>
          </div>

          {/* Sidebar */}
          <div className="space-y-8">
            {/* Settings */}
            <Card className="border-none shadow-sm bg-white">
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-slate-400" />
                  <CardTitle className="text-xs uppercase tracking-[0.2em] text-slate-400 font-bold">Narration Tuning</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-8">
                <div className="space-y-3">
                  <Label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Neural Voice</Label>
                  <Select value={voice} onValueChange={setVoice}>
                    <SelectTrigger className="h-10 rounded-xl border-slate-100 focus:ring-slate-100">
                      <SelectValue placeholder="Select high-quality voice" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="en-GB-RyanNeural">Ryan (GB, Deep)</SelectItem>
                      <SelectItem value="en-GB-ThomasNeural">Thomas (GB, Warm)</SelectItem>
                      <SelectItem value="en-US-GuyNeural">Guy (US, Bold)</SelectItem>
                      <SelectItem value="en-US-AriaNeural">Aria (US, Professional)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-5">
                  <div className="flex justify-between items-center">
                    <Label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Playback Speed</Label>
                    <span className="text-xs font-mono text-slate-400 font-bold">{speed[0] >= 0 ? '+' : ''}{speed[0]}%</span>
                  </div>
                  <Slider 
                    value={speed} 
                    onValueChange={(val) => setSpeed(val as number[])} 
                    min={-50} 
                    max={100} 
                    step={5} 
                    className="py-2"
                  />
                </div>

                <div className="space-y-5">
                  <div className="flex justify-between items-center">
                    <Label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Vocal Pitch</Label>
                    <span className="text-xs font-mono text-slate-400 font-bold">{pitch[0] >= 0 ? '+' : ''}{pitch[0]}Hz</span>
                  </div>
                  <Slider 
                    value={pitch} 
                    onValueChange={(val) => setPitch(val as number[])} 
                    min={-50} 
                    max={50} 
                    step={1} 
                    className="py-2"
                  />
                </div>
              </CardContent>
            </Card>

            {/* History */}
            <Card className="border-none shadow-sm bg-white flex flex-col h-full max-h-[550px]">
              <CardHeader className="pb-2">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-slate-400" />
                  <CardTitle className="text-xs uppercase tracking-[0.2em] text-slate-400 font-bold">Studio Archive</CardTitle>
                </div>
              </CardHeader>
              <div className="flex-1 overflow-hidden">
                <ScrollArea className="h-full px-1">
                  <AnimatePresence initial={false}>
                    {!user ? (
                      <div className="p-12 text-center flex flex-col items-center gap-2">
                        <AlertCircle className="w-8 h-8 text-slate-100" />
                        <p className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">Authentication Required</p>
                      </div>
                    ) : history.length === 0 ? (
                      <div className="p-12 text-center italic text-slate-300 text-sm">No recorded sessions.</div>
                    ) : (
                      <div className="divide-y divide-slate-50">
                        {history.map((job) => (
                          <motion.div 
                            key={job.id}
                            initial={{ opacity: 0, scale: 0.98 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="p-4 hover:bg-slate-50/50 transition-colors group relative"
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-slate-700 truncate mb-1">
                                  {job.textPreview}
                                </p>
                                <div className="flex items-center gap-3">
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider shadow-sm ${
                                    job.status === 'completed' ? 'bg-emerald-50 text-emerald-600' :
                                    job.status === 'failed' ? 'bg-rose-50 text-rose-600' :
                                    'bg-amber-100 text-amber-700 animate-pulse'
                                  }`}>
                                    {job.status}
                                  </span>
                                  <span className="text-[10px] text-slate-300 font-medium">
                                    {new Date(job.createdAt?.toDate?.() || job.createdAt).toLocaleDateString()}
                                  </span>
                                </div>
                              </div>
                              
                              {job.status === 'completed' && job.audioUrl && (
                                <a 
                                  href={job.audioUrl.startsWith('http') ? job.audioUrl : `${API_BASE}${job.audioUrl}`} 
                                  download 
                                  target="_blank" 
                                  rel="noreferrer"
                                >
                                  <Button 
                                    variant="ghost" 
                                    size="icon" 
                                    className="h-8 w-8 rounded-full hover:bg-white hover:shadow-sm"
                                  >
                                    <Download className="w-4 h-4 text-slate-600" />
                                  </Button>
                                </a>
                              )}
                              
                              {job.status === 'processing' && (
                                <Loader2 className="w-4 h-4 animate-spin text-slate-200 mt-2" />
                              )}
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </AnimatePresence>
                </ScrollArea>
              </div>
            </Card>
          </div>

        </div>
      </main>

      <footer className="border-t border-slate-100 py-12 mt-12 bg-white">
        <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex flex-col items-center md:items-start">
            <span className="text-xs text-slate-300 uppercase tracking-[0.3em] font-black italic">Narration Studio</span>
            <span className="text-[10px] text-slate-400 mt-1 font-medium italic">Empowering storytellers with professional-grade vocal synthesis.</span>
          </div>
          <div className="flex gap-8 text-[10px] uppercase font-bold text-slate-300 tracking-widest">
            <span className="cursor-pointer hover:text-slate-900 transition-colors underline underline-offset-4">Privacy</span>
            <span className="cursor-pointer hover:text-slate-900 transition-colors underline underline-offset-4">Terms</span>
            <span className="cursor-pointer hover:text-slate-900 transition-colors underline underline-offset-4">Contact</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
