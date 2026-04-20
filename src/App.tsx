import { useState, useEffect } from 'react';
import { db, auth, NarrationJob, signInWithGoogle, logout } from './lib/firebase';
import { collection, query, where, orderBy, onSnapshot, addDoc, Timestamp } from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { 
  Mic2, 
  History, 
  Settings2, 
  Download, 
  Play, 
  Trash2, 
  Upload, 
  LogIn, 
  LogOut,
  Loader2,
  FileText,
  Repeat
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import axios from 'axios';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [voice, setVoice] = useState('en-GB-RyanNeural');
  const [speed, setSpeed] = useState([0]); // percentage offset
  const [pitch, setPitch] = useState([0]); // Hz offset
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
    });

    return unsubscribe;
  }, [user]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type !== 'text/plain') {
      toast.error('Only .txt files are supported');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setText(content);
      toast.success('File uploaded successfully');
    };
    reader.readAsText(file);
  };

  const handleGenerate = async () => {
    if (!user) {
      toast.error('Please sign in to generate narration');
      return;
    }

    if (!text.trim()) {
      toast.error('Please enter or upload some text');
      return;
    }

    setIsGenerating(true);
    const speedStr = `${speed[0] >= 0 ? '+' : ''}${speed[0]}%`;
    const pitchStr = `${pitch[0] >= 0 ? '+' : ''}${pitch[0]}Hz`;

    try {
      // 1. Create job in Firestore
      const jobRef = await addDoc(collection(db, 'jobs'), {
        userId: user.uid,
        textPreview: text.substring(0, 150) + (text.length > 150 ? '...' : ''),
        voice,
        speed: speedStr,
        pitch: pitchStr,
        status: 'processing',
        createdAt: Timestamp.now(),
      });

      // 2. Call Backend
      const response = await axios.post('/api/generate', {
        text,
        voice,
        speed: speedStr,
        pitch: pitchStr,
        firestore_id: jobRef.id
      });

      // The backend returns a job ID (our firestore id or its own)
      // For this demo, we assume the backend handles external storage and updates firestore via its own logic
      // BUT for the preview, we'll wait for a simulated completion if needed
      
      toast.success('Narration job started!');
    } catch (error) {
      console.error(error);
      toast.error('Failed to start narration job');
    } finally {
      setIsGenerating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFDFD] text-slate-900 font-sans selection:bg-slate-200">
      <Toaster position="top-center" />
      
      {/* Header */}
      <header className="border-bottom border-slate-100 bg-white/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-slate-900 rounded-lg flex items-center justify-center">
              <Mic2 className="w-5 h-5 text-white" />
            </div>
            <span className="font-semibold text-lg tracking-tight">Narration Studio</span>
          </div>

          <div>
            {!user ? (
              <Button variant="outline" size="sm" onClick={signInWithGoogle} className="gap-2">
                <LogIn className="w-4 h-4" />
                Sign In
              </Button>
            ) : (
              <div className="flex items-center gap-4">
                <span className="text-sm text-slate-500 hidden sm:inline">{user.displayName}</span>
                <Button variant="ghost" size="icon" onClick={logout} className="rounded-full">
                  <LogOut className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* Left: Input and Settings */}
          <div className="lg:col-span-2 space-y-8">
            <Card className="border-slate-100 shadow-sm overflow-hidden">
              <CardHeader className="bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-xl font-medium">Text Input</CardTitle>
                    <CardDescription>Paste your story or upload a text file.</CardDescription>
                  </div>
                  <label className="cursor-pointer">
                    <input type="file" className="hidden" accept=".txt" onChange={handleFileUpload} />
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors">
                      <Upload className="w-4 h-4" />
                      Upload .txt
                    </div>
                  </label>
                </div>
              </CardHeader>
              <CardContent className="pt-6">
                <Textarea 
                  placeholder="Once upon a time..." 
                  className="min-h-[400px] text-base leading-relaxed resize-none border-none focus-visible:ring-0 p-0"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </CardContent>
              <Separator />
              <CardFooter className="py-4 flex justify-between bg-white">
                <span className="text-xs text-slate-400">
                  {text.length} characters | ~{Math.ceil(text.length / 5)} words
                </span>
                <Button 
                  onClick={handleGenerate} 
                  disabled={isGenerating || !text.trim()} 
                  className="bg-slate-900 hover:bg-slate-800 text-white px-8"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    'Generate Narration'
                  )}
                </Button>
              </CardFooter>
            </Card>
          </div>

          {/* Right: Settings and History */}
          <div className="space-y-8">
            <Card className="border-slate-100 shadow-sm">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-slate-500" />
                  <CardTitle className="text-sm uppercase tracking-wider text-slate-500 font-bold">Voice Settings</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label>Voice</Label>
                  <Select value={voice} onValueChange={setVoice}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a voice" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="en-GB-RyanNeural">Ryan (Male, British)</SelectItem>
                      <SelectItem value="en-GB-ThomasNeural">Thomas (Male, British)</SelectItem>
                      <SelectItem value="en-US-GuyNeural">Guy (Male, US)</SelectItem>
                      <SelectItem value="en-US-AriaNeural">Aria (Female, US)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-4">
                  <div className="flex justify-between">
                    <Label>Speed</Label>
                    <span className="text-xs font-mono text-slate-500">{speed[0] >= 0 ? '+' : ''}{speed[0]}%</span>
                  </div>
                  <Slider 
                    value={speed} 
                    onValueChange={(val) => setSpeed(val as number[])} 
                    min={-50} 
                    max={100} 
                    step={5} 
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Slower</span>
                    <span>Faster</span>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex justify-between">
                    <Label>Pitch</Label>
                    <span className="text-xs font-mono text-slate-500">{pitch[0] >= 0 ? '+' : ''}{pitch[0]}Hz</span>
                  </div>
                  <Slider 
                    value={pitch} 
                    onValueChange={(val) => setPitch(val as number[])} 
                    min={-50} 
                    max={50} 
                    step={1} 
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Lower</span>
                    <span>Higher</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-100 shadow-sm max-h-[500px] flex flex-col">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-slate-500" />
                  <CardTitle className="text-sm uppercase tracking-wider text-slate-500 font-bold">History</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="flex-1 overflow-hidden p-0">
                <ScrollArea className="h-[350px]">
                  {!user ? (
                    <div className="p-8 text-center">
                      <p className="text-sm text-slate-400">Sign in to see your history</p>
                    </div>
                  ) : history.length === 0 ? (
                    <div className="p-8 text-center">
                      <p className="text-sm text-slate-400">No jobs yet</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {history.map((job) => (
                        <div key={job.id} className="p-4 hover:bg-slate-50 transition-colors group">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate mb-1">{job.textPreview}</p>
                              <div className="flex items-center gap-2 text-[10px] text-slate-400">
                                <span className="bg-slate-100 px-1.5 py-0.5 rounded uppercase font-bold">{job.voice.split('-')[2]}</span>
                                <span>•</span>
                                <span>{new Date(job.createdAt.toDate?.() || job.createdAt).toLocaleDateString()}</span>
                              </div>
                            </div>
                            
                            {job.status === 'completed' && job.audioUrl && (
                              <a href={job.audioUrl} download target="_blank" rel="noreferrer">
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-8 w-8 rounded-full"
                                >
                                  <Download className="w-4 h-4 text-slate-600" />
                                </Button>
                              </a>
                            )}
                            
                            {job.status === 'processing' && (
                              <Loader2 className="w-4 h-4 animate-spin text-slate-300 mt-2" />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>

        </div>
      </main>

      <footer className="border-t border-slate-100 py-12 mt-12 bg-slate-50/50">
        <div className="max-w-5xl mx-auto px-6 text-center">
          <p className="text-xs text-slate-400 uppercase tracking-widest font-bold">Narration Studio &copy; 2026</p>
          <p className="text-xs text-slate-400 mt-2">Professional Grade AI Voices for Modern Stories</p>
        </div>
      </footer>
    </div>
  );
}
