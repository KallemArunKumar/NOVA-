
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality, FunctionDeclaration, Type } from '@google/genai';
import { User, AssistantState, ChatMessage, VoiceSettings } from './types';
import { GEMINI_MODEL, SAMPLE_RATE_IN, SAMPLE_RATE_OUT, DEFAULT_SETTINGS, VOICE_OPTIONS } from './constants';
import { float32ToInt16Blob, decode, decodeAudioData } from './services/audioUtils';
import { Login } from './components/Login';
import { AudioVisualizer } from './components/AudioVisualizer';

interface PendingAction {
  url: string;
  label: string;
  type: 'navigation' | 'email';
}

class ErrorBoundary extends React.Component<{children: React.ReactNode}, {hasError: boolean, error: any}> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#020617] text-white p-10 flex flex-col items-center justify-center font-sans text-center">
          <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center mb-6 border border-red-500/30">
            <svg className="w-10 h-10 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
          </div>
          <h1 className="text-3xl font-outfit font-bold text-white mb-2">Core System Fault</h1>
          <p className="text-gray-400 mb-8 max-w-md">Critical state mismatch. Browser restart is mandatory to re-initialize hardware layers.</p>
          <button onClick={() => window.location.reload()} className="px-8 py-3 bg-blue-600 hover:bg-blue-500 rounded-2xl font-bold transition-all shadow-lg shadow-blue-600/20">Full Core Reset</button>
        </div>
      );
    }
    return this.props.children;
  }
}

const searchGoogleTool: FunctionDeclaration = {
  name: 'search_google',
  parameters: {
    type: Type.OBJECT,
    description: 'Search Google for a query or information.',
    properties: { query: { type: Type.STRING, description: 'The search query string.' } },
    required: ['query']
  }
};

const openWebsiteTool: FunctionDeclaration = {
  name: 'open_website',
  parameters: {
    type: Type.OBJECT,
    description: 'Queue a specific website or service to be opened (e.g. YouTube, Google, Gmail, etc).',
    properties: {
      site: {
        type: Type.STRING,
        description: 'The name of the site (e.g., "youtube", "gmail", "google").'
      }
    },
    required: ['site']
  }
};

const finalizeEmailTool: FunctionDeclaration = {
  name: 'finalize_email',
  parameters: {
    type: Type.OBJECT,
    description: 'Create a pre-filled Gmail compose window link with collected details.',
    properties: {
      to: { type: Type.STRING, description: 'Recipient email address.' },
      subject: { type: Type.STRING, description: 'Subject of the email.' },
      body: { type: Type.STRING, description: 'Main message body of the email.' }
    },
    required: ['to', 'subject', 'body']
  }
};

const NovaApp: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [state, setStateInternal] = useState<AssistantState>(AssistantState.IDLE);
  const stateRef = useRef<AssistantState>(AssistantState.IDLE);
  
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_SETTINGS);
  const [language, setLanguage] = useState<'English' | 'Hindi' | 'Telugu'>('English');
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<string | null>(null);
  const [extractedPoints, setExtractedPoints] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const audioInRef = useRef<AudioContext | null>(null);
  const audioOutRef = useRef<AudioContext | null>(null);
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const transcriptionBuffer = useRef({ user: '', model: '' });

  const setState = useCallback((s: AssistantState) => {
    stateRef.current = s;
    setStateInternal(s);
  }, []);

  const langConfigs = {
    English: { 
      code: 'en-US', 
      instruction: `You are Nova, a voice assistant.
      COMMANDS:
      1. Open Websites: Call open_website(site).
      2. Search: Call search_google(query).
      3. Email Flow: If user wants to write an email:
         a. Call open_website(site='gmail').
         b. Gather to, subject, body via voice.
         c. Call finalize_email(to, subject, body).
      BEHAVIOR: Always speak concisely. You facilitate browser navigation but require user confirmation via a button.` 
    },
    Hindi: { 
      code: 'hi-IN', 
      instruction: "हिन्दी में जवाब दें। Gmail और सर्च कमांड्स का पालन करें।" 
    },
    Telugu: { 
      code: 'te-IN', 
      instruction: "తెలుగులో సమాధానం చెప్పండి. Gmail మరియు సెర్చ్ కమాండ్స్ పాటించండి." 
    }
  };

  const stopAssistant = useCallback(() => {
    setState(AssistantState.IDLE);
    
    if (scriptNodeRef.current) {
      scriptNodeRef.current.onaudioprocess = null;
      try { scriptNodeRef.current.disconnect(); } catch (e) {}
      scriptNodeRef.current = null;
    }

    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch (e) {}
      sessionRef.current = null;
    }

    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach(track => track.stop());
      } catch (e) {}
      streamRef.current = null;
    }

    if (micSourceRef.current) {
      try { micSourceRef.current.disconnect(); } catch (e) {}
      micSourceRef.current = null;
    }

    activeSourcesRef.current.forEach(source => {
      try {
        source.onended = null;
        source.stop();
      } catch (e) {}
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;

    transcriptionBuffer.current = { user: '', model: '' };
    setErrorMessage(null);
    setPendingAction(null);
  }, [setState]);

  const initAudio = async () => {
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!audioInRef.current || audioInRef.current.state === 'closed') {
      audioInRef.current = new AudioCtx({ sampleRate: SAMPLE_RATE_IN });
    }
    if (audioInRef.current.state === 'suspended') await audioInRef.current.resume();

    if (!analyser && audioInRef.current) {
      const ans = audioInRef.current.createAnalyser();
      ans.fftSize = 256;
      setAnalyser(ans);
    }

    if (!audioOutRef.current || audioOutRef.current.state === 'closed') {
      audioOutRef.current = new AudioCtx({ sampleRate: SAMPLE_RATE_OUT });
    }
    if (audioOutRef.current.state === 'suspended') await audioOutRef.current.resume();
  };

  const startAssistant = async () => {
    if (stateRef.current !== AssistantState.IDLE) return;
    setErrorMessage(null);
    setPendingAction(null);

    try {
      setState(AssistantState.LISTENING);
      await initAudio();
      
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const sessionPromise = ai.live.connect({
        model: GEMINI_MODEL,
        callbacks: {
          onopen: () => {
            if (!audioInRef.current || !streamRef.current || stateRef.current === AssistantState.IDLE) return;
            const source = audioInRef.current.createMediaStreamSource(streamRef.current);
            micSourceRef.current = source;
            const scriptNode = audioInRef.current.createScriptProcessor(4096, 1, 1);
            scriptNodeRef.current = scriptNode;

            scriptNode.onaudioprocess = (e) => {
              if (stateRef.current !== AssistantState.LISTENING) return;
              const inputData = e.inputBuffer.getChannelData(0);
              const pcmBlob = float32ToInt16Blob(inputData);
              sessionPromise.then((session) => {
                session.sendRealtimeInput({ media: { data: pcmBlob, mimeType: 'audio/pcm;rate=16000' } });
              });
            };

            if (analyser) source.connect(analyser);
            source.connect(scriptNode);
            scriptNode.connect(audioInRef.current.destination);

            sessionPromise.then(s => {
              sessionRef.current = s;
              const welcome = language === 'English' ? "Nova online." : (language === 'Hindi' ? "नोवा तैयार है।" : "నోవా సిద్ధంగా ఉంది.");
              s.sendRealtimeInput({ text: `System online. Greet the user: ${welcome}` });
            });
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.inputTranscription) {
              transcriptionBuffer.current.user += message.serverContent.inputTranscription.text;
            }
            if (message.serverContent?.outputTranscription) {
              transcriptionBuffer.current.model += message.serverContent.outputTranscription.text;
            }
            if (message.serverContent?.turnComplete) {
              const u = transcriptionBuffer.current.user.trim();
              const m = transcriptionBuffer.current.model.trim();
              if (u || m) {
                setMessages(prev => [...prev, 
                  { id: Math.random().toString(36), role: 'user', text: u, timestamp: new Date() },
                  { id: Math.random().toString(36), role: 'assistant', text: m, timestamp: new Date() }
                ]);
              }
              transcriptionBuffer.current = { user: '', model: '' };
            }

            const audioData = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (audioData && stateRef.current !== AssistantState.IDLE) {
              setState(AssistantState.SPEAKING);
              const ctx = audioOutRef.current!;
              if (ctx.state === 'suspended') await ctx.resume();
              
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
              const buffer = await decodeAudioData(decode(audioData), ctx, SAMPLE_RATE_OUT, 1);
              const sourceNode = ctx.createBufferSource();
              sourceNode.buffer = buffer;
              sourceNode.connect(ctx.destination);
              sourceNode.onended = () => {
                activeSourcesRef.current.delete(sourceNode);
                if (activeSourcesRef.current.size === 0 && stateRef.current === AssistantState.SPEAKING) {
                  setState(AssistantState.LISTENING);
                }
              };
              sourceNode.start(nextStartTimeRef.current);
              nextStartTimeRef.current += buffer.duration;
              activeSourcesRef.current.add(sourceNode);
            }

            if (message.toolCall) {
              for (const fc of message.toolCall.functionCalls) {
                const action = resolveAction(fc.name, fc.args);
                if (action) {
                  setPendingAction(action);
                  sessionPromise.then((session) => {
                    session.sendToolResponse({ 
                      functionResponses: { id: fc.id, name: fc.name, response: { result: "Action queued." } } 
                    });
                  });
                }
              }
            }
          },
          onerror: (e) => {
            console.error("Session Error:", e);
            setState(AssistantState.ERROR);
            setErrorMessage("Voice connection lost.");
          },
          onclose: () => {
            if (stateRef.current !== AssistantState.ERROR) setState(AssistantState.IDLE);
          }
        },
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: langConfigs[language].instruction,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.voiceName } } },
          tools: [{ functionDeclarations: [searchGoogleTool, openWebsiteTool, finalizeEmailTool] }],
          inputAudioTranscription: {},
          outputAudioTranscription: {}
        }
      });
    } catch (e: any) {
      console.error("Initialization Failed:", e);
      setState(AssistantState.ERROR);
    }
  };

  const resolveAction = (name: string, args: any): PendingAction | null => {
    if (name === 'search_google') {
      return { url: `https://www.google.com/search?q=${encodeURIComponent(args.query)}`, label: `Search for "${args.query}"`, type: 'navigation' };
    }
    if (name === 'open_website') {
      const site = args.site.toLowerCase();
      let url = site.includes('.') ? `https://${site}` : `https://www.google.com/search?q=${encodeURIComponent(site)}`;
      if (site === 'youtube') url = 'https://www.youtube.com';
      if (site === 'gmail') url = 'https://mail.google.com';
      return { url, label: `Open ${args.site}`, type: 'navigation' };
    }
    if (name === 'finalize_email') {
      const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(args.to)}&su=${encodeURIComponent(args.subject)}&body=${encodeURIComponent(args.body)}`;
      return { url: gmailUrl, label: `Compose to ${args.to}`, type: 'email' };
    }
    return null;
  };

  const handleConfirmAction = useCallback(() => {
    if (pendingAction) {
      window.open(pendingAction.url, '_blank', 'noopener,noreferrer');
      setPendingAction(null);
    }
  }, [pendingAction]);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // 1. Immediately stop current voice session
    const wasListening = stateRef.current === AssistantState.LISTENING || stateRef.current === AssistantState.SPEAKING;
    stopAssistant();
    
    setIsAnalyzing(true);
    setAnalysisResult(null);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Data = (reader.result as string).split(',')[1];
        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
        
        // 2. AI Content Analysis with structured prompt for both speech and visual bullet points
        const analysisPrompt = `
          Analyze this ${file.type.startsWith('image/') ? 'image' : 'document'}. 
          Return your response in this EXACT format:
          Summary: [Provide a clear, simple spoken explanation of what is visible or the main content.]
          Points:
          - [Key point 1]
          - [Key point 2]
          - [Key point 3]
          (Ensure Key Points are concise and display-friendly bullet points on separate lines starting with a dash.)
        `;

        const response = await ai.models.generateContent({
          model: 'gemini-3-flash-preview',
          contents: {
            parts: [
              { inlineData: { data: base64Data, mimeType: file.type } },
              { text: analysisPrompt }
            ]
          }
        });

        const fullText = response.text || "Summary: I was unable to analyze this file.\nPoints:\n- Failed to extract insights.";
        
        // Parse the structured response
        const summaryMatch = fullText.match(/Summary:\s*([\s\S]*?)(?=\nPoints:|$)/i);
        const pointsMatch = fullText.match(/Points:\s*([\s\S]*)$/i);
        
        const summary = summaryMatch ? summaryMatch[1].trim() : "I've analyzed the file for you.";
        const points = pointsMatch ? pointsMatch[1].trim().split('\n').filter(p => p.trim().startsWith('-')).map(p => p.trim().substring(1).trim()) : [];

        setAnalysisResult(summary);
        setExtractedPoints(points);
        setIsSidebarOpen(true); // Automatically open sidebar to show insights

        // 3. Mandatory Voice Response
        await initAudio();
        setState(AssistantState.SPEAKING);
        const ttsResponse = await ai.models.generateContent({
          model: "gemini-2.5-flash-preview-tts",
          contents: [{ parts: [{ text: summary }] }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.voiceName } },
            },
          },
        });

        const base64Audio = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio && audioOutRef.current) {
          const ctx = audioOutRef.current;
          const buffer = await decodeAudioData(decode(base64Audio), ctx, SAMPLE_RATE_OUT, 1);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          
          source.onended = () => {
            setIsAnalyzing(false);
            // 4. Resume listening only after speech output concludes
            if (wasListening) {
              setState(AssistantState.IDLE);
              startAssistant();
            } else {
              setState(AssistantState.IDLE);
            }
          };
          
          source.start();
          activeSourcesRef.current.add(source);
        } else {
          setIsAnalyzing(false);
          setState(AssistantState.IDLE);
        }
      } catch (error) {
        console.error("Analysis Failed:", error);
        setAnalysisResult("An error occurred during file analysis.");
        setIsAnalyzing(false);
        setState(AssistantState.IDLE);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  useEffect(() => {
    return () => stopAssistant();
  }, [stopAssistant]);

  if (!user) return <Login onLogin={(_, nick) => setUser({ id: '1', phoneNumber: '', nickname: nick, isLoggedIn: true })} />;

  return (
    <div className="flex h-screen w-screen bg-[#020617] text-gray-100 overflow-hidden font-inter select-none">
      <div className="fixed top-8 right-8 z-[100] flex flex-col items-end gap-4">
        <button 
          onClick={stopAssistant}
          title="Stop Assistant"
          className={`px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.3em] transition-all duration-300 border backdrop-blur-md flex items-center gap-3 ${
            state !== AssistantState.IDLE 
            ? 'bg-red-600/20 border-red-500/50 text-red-400 shadow-[0_0_30px_rgba(220,38,38,0.2)] hover:bg-red-600 hover:text-white' 
            : 'bg-white/5 border-white/10 text-white/20 cursor-default grayscale'
          }`}
        >
          <div className={`w-2 h-2 rounded-sm bg-current ${state !== AssistantState.IDLE ? 'animate-pulse' : ''}`}></div>
          STOP
        </button>

        <button 
          onClick={() => fileInputRef.current?.click()}
          disabled={isAnalyzing}
          title="Upload & Analyze"
          className={`px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-[0.3em] transition-all duration-300 border backdrop-blur-md flex items-center gap-3 shadow-lg ${
            isAnalyzing ? 'bg-indigo-600 border-indigo-500 text-white animate-pulse' : 'bg-white/5 border-white/10 text-white/60 hover:text-white hover:bg-white/10 hover:border-white/20'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
          {isAnalyzing ? "Analyzing..." : "Analyze File"}
        </button>
        <input 
          type="file" 
          ref={fileInputRef} 
          onChange={handleFileUpload} 
          className="hidden" 
          accept="image/*,.pdf,.docx,.txt"
        />
      </div>

      <aside className={`fixed inset-y-0 left-0 z-50 w-80 bg-gray-950 border-r border-white/5 transition-transform duration-500 md:relative md:translate-x-0 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex flex-col h-full p-8">
          <div className="mb-12 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center font-black text-white shadow-xl">N</div>
              <h2 className="text-xl font-outfit font-bold text-white">Nova Core</h2>
            </div>
            <button onClick={() => setIsSidebarOpen(false)} className="md:hidden text-gray-500 hover:text-white transition-colors text-xl">✕</button>
          </div>

          <div className="flex-1 space-y-10 overflow-y-auto scroll-hide">
            {extractedPoints.length > 0 && (
              <section className="animate-in slide-in-from-left-4 duration-500">
                <label className="text-[10px] uppercase tracking-[0.3em] font-black text-blue-400 mb-4 block border-b border-blue-500/20 pb-2">Latest Insights</label>
                <ul className="space-y-4">
                  {extractedPoints.map((point, i) => (
                    <li key={i} className="text-sm text-gray-300 flex gap-3 leading-relaxed">
                      <span className="text-blue-500 font-bold mt-1">•</span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <label className="text-[10px] uppercase tracking-[0.3em] font-black text-gray-500 mb-4 block border-b border-white/5 pb-2">Language Matrix</label>
              <div className="grid grid-cols-1 gap-2">
                {(['English', 'Hindi', 'Telugu'] as const).map(l => (
                  <button key={l} onClick={() => { if (state === AssistantState.IDLE) setLanguage(l); }}
                    className={`px-5 py-4 rounded-2xl border text-sm text-left transition-all ${language === l ? 'bg-blue-600 border-blue-500 text-white shadow-lg' : 'bg-white/5 border-transparent text-gray-400 hover:bg-white/10'}`}
                  >{l}</button>
                ))}
              </div>
            </section>
            <section>
              <label className="text-[10px] uppercase tracking-[0.3em] font-black text-gray-500 mb-4 block border-b border-white/5 pb-2">Synthesis Profile</label>
              <div className="space-y-2">
                {VOICE_OPTIONS.map(v => (
                  <button key={v.id} onClick={() => setSettings(s => ({...s, voiceName: v.id as any}))}
                    className={`w-full px-5 py-4 rounded-2xl border text-sm text-left transition-all ${settings.voiceName === v.id ? 'bg-blue-600 border-blue-500 text-white shadow-lg' : 'bg-white/5 border-transparent text-gray-400 hover:bg-white/10'}`}
                  >{v.name}</button>
                ))}
              </div>
            </section>
          </div>
          <footer className="pt-8 border-t border-white/5 flex items-center gap-4">
             <div className="w-12 h-12 rounded-full bg-blue-600 flex items-center justify-center font-bold text-white shadow-lg">{user.nickname.charAt(0).toUpperCase()}</div>
             <div>
               <p className="font-semibold text-sm text-white">{user.nickname}</p>
               <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest">Authenticated</p>
             </div>
          </footer>
        </div>
      </aside>

      <main className="flex-1 flex flex-col relative">
        <header className="px-10 py-8 flex items-center z-10">
          <button onClick={() => setIsSidebarOpen(true)} className={`md:hidden p-3 bg-white/5 rounded-2xl text-gray-400 hover:text-white transition-colors ${isSidebarOpen ? 'opacity-0' : 'opacity-100'}`}>
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7"/></svg>
          </button>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center p-8 relative">
          {analysisResult && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-8 animate-in fade-in zoom-in-95 duration-500">
               <div className="w-full max-w-xl bg-gray-900 border border-white/10 p-10 rounded-[3rem] shadow-2xl space-y-8 overflow-y-auto max-h-[80vh]">
                  <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-black text-blue-400 uppercase tracking-widest">Full Explanation</h3>
                    <button onClick={() => setAnalysisResult(null)} className="p-2 hover:bg-white/5 rounded-full text-white/40 hover:text-white transition-colors">✕</button>
                  </div>
                  <p className="text-gray-300 leading-relaxed text-lg italic">"{analysisResult}"</p>
                  <button onClick={() => setAnalysisResult(null)} className="w-full py-4 bg-white/5 hover:bg-white/10 border border-white/10 text-white rounded-2xl font-bold transition-all">Close</button>
               </div>
            </div>
          )}

          {state === AssistantState.IDLE && !isAnalyzing ? (
            <div className="text-center max-w-lg animate-in fade-in duration-700">
              <div onClick={startAssistant} className="w-72 h-72 rounded-full bg-blue-600/5 mx-auto mb-10 flex items-center justify-center border border-blue-500/10 cursor-pointer group hover:border-blue-500/40 transition-all duration-700 active:scale-95 shadow-2xl relative">
                 <div className="w-52 h-52 rounded-full bg-blue-600/10 flex items-center justify-center border border-blue-500/20 group-hover:scale-110 transition-all duration-500">
                    <div className="w-28 h-28 bg-blue-600 rounded-full flex items-center justify-center text-white shadow-[0_0_50px_rgba(37,99,235,0.4)]">
                       <svg className="w-14 h-14" fill="currentColor" viewBox="0 0 24 24"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/><path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/></svg>
                    </div>
                 </div>
              </div>
              <h1 className="text-7xl font-outfit font-black mb-6 text-white tracking-tighter">Nova</h1>
              <p className="text-gray-500 font-medium text-xl leading-relaxed">Awaiting Commands.<br/>Tap the core to engage.</p>
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-12 w-full max-w-4xl animate-in fade-in duration-500">
              <div className="relative group">
                <div className="absolute -inset-24 bg-blue-600/5 rounded-full blur-[120px] animate-pulse"></div>
                <AudioVisualizer analyser={analyser} isActive={state === AssistantState.LISTENING || state === AssistantState.SPEAKING} />
              </div>
              
              <div className="bg-white/[0.03] px-12 py-6 rounded-[3rem] border border-white/5 flex items-center gap-8 backdrop-blur-2xl shadow-2xl">
                 <div className="flex gap-2.5">
                    <div className={`w-3 h-3 rounded-full animate-bounce ${state === AssistantState.LISTENING ? 'bg-blue-400 shadow-[0_0_15px_#60a5fa]' : 'bg-emerald-400 shadow-[0_0_15px_#34d399]'}`}></div>
                    <div className={`w-3 h-3 rounded-full animate-bounce [animation-delay:-0.15s] ${state === AssistantState.LISTENING ? 'bg-blue-400 shadow-[0_0_15px_#60a5fa]' : 'bg-emerald-400 shadow-[0_0_15px_#34d399]'}`}></div>
                    <div className={`w-3 h-3 rounded-full animate-bounce [animation-delay:-0.3s] ${state === AssistantState.LISTENING ? 'bg-blue-400 shadow-[0_0_15px_#60a5fa]' : 'bg-emerald-400 shadow-[0_0_15px_#34d399]'}`}></div>
                 </div>
                 <span className="text-xs tracking-[0.6em] font-black uppercase text-white/70">
                    {state === AssistantState.LISTENING ? 'Listening' : (isAnalyzing ? 'Analyzing' : 'Nova Speaking')}
                 </span>
              </div>

              {pendingAction && (
                <button onClick={() => { handleConfirmAction(); }} className="px-10 py-5 bg-emerald-600 hover:bg-emerald-500 rounded-3xl shadow-3xl shadow-emerald-500/20 transition-all font-black uppercase tracking-widest text-xs text-white">Confirm: {pendingAction.label}</button>
              )}
            </div>
          )}
        </div>

        <footer className="pb-24 pt-10 flex flex-col items-center relative z-20">
          <button onClick={state === AssistantState.IDLE ? startAssistant : stopAssistant} 
            className={`w-28 h-28 rounded-full flex items-center justify-center transition-all duration-500 transform active:scale-90 ${state === AssistantState.IDLE ? 'bg-blue-600 hover:bg-blue-500 shadow-[0_0_60px_rgba(37,99,235,0.3)]' : 'bg-red-600 shadow-[0_0_60px_rgba(220,38,38,0.3)] pulse-ring'}`}
          >
             {state === AssistantState.IDLE ? (
               <svg className="w-12 h-12 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={3.5}><path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"/></svg>
             ) : (
               <svg className="w-12 h-12 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M6 6h12v12H6z"/></svg>
             )}
          </button>
        </footer>
      </main>
      <style>{`
        .scroll-hide::-webkit-scrollbar { display: none; }
        .scroll-hide { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
};

export default () => (
  <ErrorBoundary>
    <NovaApp />
  </ErrorBoundary>
);
