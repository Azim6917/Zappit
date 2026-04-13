// ============================================================
//  Reflex Blitz v2 — App.jsx
//  Stack: React 18 + Vite + Tailwind + Firebase + Web Audio API
// ============================================================
import app from "./firebase";
import { useState, useEffect, useRef, useCallback } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { initializeApp } from "firebase/app";
import { getFirestore, collection, addDoc, getDocs, query, orderBy, limit } from "firebase/firestore";

// ─────────────────────────────────────────────
//  🔥 FIREBASE CONFIG — Replace with your own!
//  Get it from: https://console.firebase.google.com
// ─────────────────────────────────────────────
// const firebaseConfig = {
//   apiKey: "YOUR_API_KEY",
//   authDomain: "YOUR_AUTH_DOMAIN",
//   projectId: "YOUR_PROJECT_ID",
//   storageBucket: "YOUR_STORAGE_BUCKET",
//   messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
//   appId: "YOUR_APP_ID",
// };
// const fbApp = initializeApp(firebaseConfig);
// const db = getFirestore(fbApp);

// ─────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────
const THEMES = {
  neon:      { name:"Neon",      bg:"#08081a", accent:"#00f7ff", accent2:"#ff4ef7", target:"#00f7ff", miss:"#ff4444" },
  cyberpunk: { name:"Cyberpunk", bg:"#0d0900", accent:"#ffe94e", accent2:"#ff6b35", target:"#ffe94e", miss:"#ff2200" },
  matrix:    { name:"Matrix",    bg:"#000d00", accent:"#00ff41", accent2:"#00cc33", target:"#00ff41", miss:"#ff0000" },
  blood:     { name:"Blood Red", bg:"#0d0000", accent:"#ff2244", accent2:"#ff6644", target:"#ff2244", miss:"#ffffff" },
  galaxy:    { name:"Galaxy",    bg:"#06000f", accent:"#a78bfa", accent2:"#ec4899", target:"#a78bfa", miss:"#ff4ef7" },
};

const TARGET_COLORS = [
  { bg:"rgba(0,247,255,0.15)",   border:"#00f7ff", glow:"#00f7ff" },
  { bg:"rgba(255,78,247,0.15)",  border:"#ff4ef7", glow:"#ff4ef7" },
  { bg:"rgba(255,233,78,0.15)",  border:"#ffe94e", glow:"#ffe94e" },
  { bg:"rgba(78,255,145,0.15)",  border:"#4eff91", glow:"#4eff91" },
  { bg:"rgba(255,107,53,0.15)",  border:"#ff6b35", glow:"#ff6b35" },
];

const MODES = [
  { id:"classic",   label:"Classic",   icon:"🎯", desc:"Click targets before they vanish. 5 misses = game over." },
  { id:"precision", label:"Precision", icon:"🔬", desc:"Tiny targets, 1 miss ends the game." },
  { id:"blitz",     label:"Blitz",     icon:"⚡", desc:"30 seconds. Click as many as possible." },
  { id:"tracking",  label:"Tracking",  icon:"👁️", desc:"Targets move — stay locked on!" },
  { id:"gridshot",  label:"Gridshot",  icon:"🔲", desc:"Clear all 6 grid targets as fast as possible." },
  { id:"microshot", label:"Microshot", icon:"🔭", desc:"Tiny moving targets. Max precision required." },
  { id:"flicking",  label:"Flicking",  icon:"🌪️", desc:"Single target flicks across screen. Train fast flicks." },
];

const pad = n => String(n).padStart(2,"0");
const fmtTime = s => `${pad(Math.floor(s/60))}:${pad(s%60)}`;
const fmt = ms => ms < 1000 ? `${ms}ms` : `${(ms/1000).toFixed(2)}s`;

// ─────────────────────────────────────────────
//  🔊 Web Audio Sound Engine
// ─────────────────────────────────────────────
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.musicEnabled = true;
    this.musicNode = null;
    this.gainNode = null;
  }
  init() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
  }
  resume() { if (this.ctx?.state === "suspended") this.ctx.resume(); }

  _playTone(freq, type, dur, vol, delay=0) {
    if (!this.enabled || !this.ctx) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.connect(g); g.connect(this.ctx.destination);
    o.type = type; o.frequency.setValueAtTime(freq, this.ctx.currentTime + delay);
    g.gain.setValueAtTime(vol, this.ctx.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + delay + dur);
    o.start(this.ctx.currentTime + delay);
    o.stop(this.ctx.currentTime + delay + dur);
  }

  hit(combo=1) {
    this.resume();
    const freq = Math.min(600 + combo * 40, 1200);
    this._playTone(freq, "sine", 0.08, 0.25);
    this._playTone(freq * 1.5, "sine", 0.05, 0.1, 0.04);
  }
  miss() {
    this.resume();
    this._playTone(180, "sawtooth", 0.15, 0.2);
    this._playTone(120, "sawtooth", 0.1, 0.15, 0.05);
  }
  combo(n) {
    this.resume();
    [440,554,659,880].slice(0, Math.min(n,4)).forEach((f,i) => this._playTone(f,"sine",0.1,0.15,i*0.06));
  }
  levelUp() {
    this.resume();
    [523,659,784,1047].forEach((f,i) => this._playTone(f,"sine",0.12,0.18,i*0.08));
  }
  gameOver() {
    this.resume();
    [440,330,220,110].forEach((f,i) => this._playTone(f,"sawtooth",0.2,0.2,i*0.12));
  }
  countdownBeep(last=false) {
    this.resume();
    this._playTone(last ? 880 : 440, "sine", 0.1, 0.3);
  }

  startMusic() {
    if (!this.musicEnabled || !this.ctx) return;
    this.stopMusic();
    const bpm = 128, beat = 60/bpm;
    const notes = [110,110,138,110,146,138,110,130];
    let step = 0;
    const tick = () => {
      if (!this.musicEnabled) return;
      const f = notes[step % notes.length];
      this._playTone(f, "square", beat*0.4, 0.04);
      this._playTone(f*2, "sine", beat*0.2, 0.02);
      step++;
      this._musicTimer = setTimeout(tick, beat * 500);
    };
    tick();
  }
  stopMusic() {
    clearTimeout(this._musicTimer);
  }
}
const sound = new SoundEngine();

// ─────────────────────────────────────────────
//  Local storage hook
// ─────────────────────────────────────────────
function useLS(key, init) {
  const [val, setVal] = useState(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : init; } catch { return init; }
  });
  const set = useCallback(v => {
    setVal(v);
    try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
  }, [key]);
  return [val, set];
}

// ─────────────────────────────────────────────
//  Main App
// ─────────────────────────────────────────────
export default function App() {
  const [screen, setScreen]     = useState("menu");
  const [tab, setTab]           = useState("play");
  const [mode, setMode]         = useState("classic");
  const [countdown, setCountdown] = useState(3);
  const [targets, setTargets]   = useState([]);
  const [score, setScore]       = useState(0);
  const [misses, setMisses]     = useState(0);
  const [combo, setCombo]       = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [hits, setHits]         = useState(0);
  const [level, setLevel]       = useState(1);
  const [timeLeft, setTimeLeft] = useState(30);
  const [floats, setFloats]     = useState([]);
  const [missFlash, setMissFlash] = useState(false);
  const [results, setResults]   = useState(null);
  const [onlineLB, setOnlineLB] = useState([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [gridCleared, setGridCleared] = useState(0);

  const [theme, setTheme]       = useLS("rfx_theme", "neon");
  const [playerName, setPlayerName] = useLS("rfx_name", "");
  const [nameInput, setNameInput] = useState("");
  const [showNameModal, setShowNameModal] = useState(false);
  const [localLB, setLocalLB]   = useLS("rfx_lb", []);
  const [allStats, setAllStats] = useLS("rfx_stats", { totalGames:0, totalHits:0, totalMisses:0, bestScore:0, bestCombo:0, bestReact:null });
  const [history, setHistory]   = useLS("rfx_history", []);
  const [soundOn, setSoundOn]   = useLS("rfx_sound", true);
  const [musicOn, setMusicOn]   = useLS("rfx_music", true);
  const [sensitivity, setSensitivity] = useLS("rfx_sens", 50);
  const [dpi, setDpi]           = useLS("rfx_dpi", 800);
  const [customColors, setCustomColors] = useLS("rfx_colors", false);

  const T = THEMES[theme] || THEMES.neon;
  const MAX_MISSES = mode === "precision" ? 1 : 5;
  const HAS_TIMER = mode === "blitz";

  const arenaRef    = useRef(null);
  const gameRef     = useRef({ active:false, score:0, misses:0, combo:0, maxCombo:0, hits:0, level:1, reactTimes:[], spawnInterval:1000, lifetime:2200, gridRound:0 });
  const spawnTimer  = useRef(null);
  const tickTimer   = useRef(null);
  const floatId     = useRef(0);
  const targetId    = useRef(0);

  // sync sound settings
  useEffect(() => { sound.enabled = soundOn; }, [soundOn]);
  useEffect(() => { sound.musicEnabled = musicOn; }, [musicOn]);

  // ── Countdown ──
  useEffect(() => {
    if (screen !== "countdown") return;
    sound.init();
    setCountdown(3);
    let n = 3;
    const iv = setInterval(() => {
      sound.countdownBeep(n === 1);
      n--;
      if (n <= 0) { clearInterval(iv); launchGame(); }
      else setCountdown(n);
    }, 800);
    return () => clearInterval(iv);
  }, [screen]);

  const startCountdown = () => {
    const g = gameRef.current;
    Object.assign(g, { active:false, score:0, misses:0, combo:0, maxCombo:0, hits:0, level:1, reactTimes:[], gridRound:0 });
    g.spawnInterval = mode==="blitz"?700 : mode==="precision"?1400 : mode==="flicking"?1200 : mode==="gridshot"?800 : 1000;
    g.lifetime      = mode==="precision"?1600 : mode==="blitz"?1400 : mode==="microshot"?1200 : mode==="flicking"?1400 : 2200;
    setScore(0); setMisses(0); setCombo(0); setMaxCombo(0); setHits(0); setLevel(1);
    setTargets([]); setFloats([]); setTimeLeft(30); setGridCleared(0);
    setScreen("countdown");
  };

  const launchGame = () => {
    gameRef.current.active = true;
    if (musicOn) { sound.init(); sound.startMusic(); }
    setScreen("game");
  };

  // ── Blitz countdown ──
  useEffect(() => {
    if (screen !== "game" || !HAS_TIMER) return;
    tickTimer.current = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) { endGame(); return 0; }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(tickTimer.current);
  }, [screen, mode]);

  // ── Spawn loop ──
  useEffect(() => {
    if (screen !== "game") return;
    if (mode === "gridshot") { spawnGrid(); return; }
    scheduleSpawn();
    return () => clearTimeout(spawnTimer.current);
  }, [screen]);

  const scheduleSpawn = () => {
    spawnTimer.current = setTimeout(() => {
      if (!gameRef.current.active) return;
      spawnTarget();
      scheduleSpawn();
    }, gameRef.current.spawnInterval + Math.random() * 250);
  };

  // ── Gridshot: spawn 6 grid targets ──
  const spawnGrid = () => {
    if (!arenaRef.current || !gameRef.current.active) return;
    const rect = arenaRef.current.getBoundingClientRect();
    const cols = 3, rows = 2, size = 56;
    const gw = rect.width * 0.6, gh = rect.height * 0.6;
    const ox = rect.width * 0.2, oy = rect.height * 0.2;
    const newTargets = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = ox + (c / (cols-1)) * gw;
        const y = oy + (r / (rows-1)) * gh;
        const color = TARGET_COLORS[Math.floor(Math.random() * TARGET_COLORS.length)];
        const id = ++targetId.current;
        newTargets.push({ id, x, y, size, color, spawnTime: Date.now(), lifetime: 8000, progress: 0, vx:0, vy:0 });
      }
    }
    setTargets(newTargets);
  };

  const spawnTarget = () => {
    if (!arenaRef.current || !gameRef.current.active) return;
    const g = gameRef.current;
    const rect = arenaRef.current.getBoundingClientRect();
    const isFlick = mode === "flicking";
    const isMicro = mode === "microshot";

    const baseSize = isMicro ? 18 : isFlick ? 50 : mode==="precision" ? 28 : 60;
    const size = Math.max(isMicro?10:isFlick?36:20, baseSize - g.level * (isMicro?0.5:2));
    const pad = size + 16;
    const x = pad + Math.random() * (rect.width - pad*2);
    const y = pad + Math.random() * (rect.height - pad*2);
    const color = TARGET_COLORS[Math.floor(Math.random() * TARGET_COLORS.length)];
    const id = ++targetId.current;
    const vx = (mode==="tracking"||isMicro) ? (Math.random()-0.5)*1.8 : 0;
    const vy = (mode==="tracking"||isMicro) ? (Math.random()-0.5)*1.8 : 0;
    const t = { id, x, y, size, color, spawnTime: Date.now(), lifetime: g.lifetime, progress:0, vx, vy };
    setTargets(prev => [...prev, t]);

    setTimeout(() => {
      setTargets(prev => {
        if (prev.find(p => p.id === id)) { registerMiss(); return prev.filter(p => p.id !== id); }
        return prev;
      });
    }, g.lifetime);
  };

  // ── Move targets (tracking / microshot) ──
  useEffect(() => {
    if (screen !== "game" || (mode !== "tracking" && mode !== "microshot")) return;
    const iv = setInterval(() => {
      if (!arenaRef.current) return;
      const rect = arenaRef.current.getBoundingClientRect();
      setTargets(prev => prev.map(t => {
        let nx = t.x + t.vx * 2, ny = t.y + t.vy * 2;
        let nvx = t.vx, nvy = t.vy;
        if (nx < t.size || nx > rect.width - t.size) nvx = -nvx;
        if (ny < t.size || ny > rect.height - t.size) nvy = -nvy;
        return { ...t, x:nx, y:ny, vx:nvx, vy:nvy };
      }));
    }, 16);
    return () => clearInterval(iv);
  }, [screen, mode]);

  // ── Progress ring ──
  useEffect(() => {
    if (screen !== "game") return;
    const iv = setInterval(() => {
      setTargets(prev => prev.map(t => ({ ...t, progress: Math.min(1,(Date.now()-t.spawnTime)/t.lifetime) })));
    }, 50);
    return () => clearInterval(iv);
  }, [screen]);

  const registerMiss = () => {
    const g = gameRef.current;
    if (!g.active) return;
    g.misses++; g.combo = 0;
    setMisses(g.misses); setCombo(0);
    setMissFlash(true); setTimeout(() => setMissFlash(false), 200);
    sound.miss();
    if (g.misses >= MAX_MISSES) endGame();
  };

  const hitTarget = (e, t) => {
    e.stopPropagation();
    const g = gameRef.current;
    if (!g.active) return;
    setTargets(prev => prev.filter(p => p.id !== t.id));
    const rt = Date.now() - t.spawnTime;
    g.reactTimes.push(rt);
    g.hits++; g.combo++;
    if (g.combo > g.maxCombo) g.maxCombo = g.combo;
    const pts = Math.round((1500 / Math.max(rt,80)) * Math.max(1, g.combo*0.5) * g.level);
    g.score += pts;
    setScore(g.score); setHits(g.hits); setCombo(g.combo); setMaxCombo(g.maxCombo);

    sound.hit(g.combo);
    if (g.combo > 0 && g.combo % 5 === 0) sound.combo(Math.floor(g.combo/5));

    // Gridshot: check if all cleared
    if (mode === "gridshot") {
      setTargets(prev => {
        const remaining = prev.filter(p => p.id !== t.id);
        if (remaining.length === 0) {
          g.score += 500; setScore(g.score);
          setGridCleared(c => c+1);
          setTimeout(() => spawnGrid(), 300);
        }
        return remaining;
      });
    }

    if (g.hits % 10 === 0 && mode !== "gridshot") {
      g.level++;
      g.spawnInterval = Math.max(300, g.spawnInterval - 80);
      g.lifetime = Math.max(700, g.lifetime - 100);
      setLevel(g.level);
      sound.levelUp();
      clearTimeout(spawnTimer.current);
      if (mode !== "gridshot") scheduleSpawn();
    }

    // Float
    const fid = ++floatId.current;
    const rect = arenaRef.current?.getBoundingClientRect();
    const fx = t.x / (rect?.width||1) * 100;
    const fy = t.y / (rect?.height||1) * 100;
    setFloats(prev => [...prev, { id:fid, text:`+${pts}`, x:fx, y:fy, combo:g.combo, color:t.color.border }]);
    setTimeout(() => setFloats(prev => prev.filter(f => f.id !== fid)), 700);
  };

  const handleArenaMiss = e => { if (e.target === arenaRef.current) registerMiss(); };

  const endGame = () => {
    const g = gameRef.current;
    g.active = false;
    clearTimeout(spawnTimer.current);
    clearInterval(tickTimer.current);
    sound.stopMusic(); sound.gameOver();
    setTargets([]);
    const avgRT = g.reactTimes.length ? Math.round(g.reactTimes.reduce((a,b)=>a+b,0)/g.reactTimes.length) : 0;
    const acc = g.hits+g.misses > 0 ? Math.round(g.hits/(g.hits+g.misses)*100) : 0;
    const res = { score:g.score, hits:g.hits, misses:g.misses, combo:g.maxCombo, avgRT, acc, mode, level:g.level };
    setResults(res);

    // local stats
    setAllStats(prev => ({
      totalGames: prev.totalGames+1,
      totalHits: prev.totalHits+g.hits,
      totalMisses: prev.totalMisses+g.misses,
      bestScore: Math.max(prev.bestScore, g.score),
      bestCombo: Math.max(prev.bestCombo, g.maxCombo),
      bestReact: prev.bestReact===null ? avgRT : (avgRT>0 ? Math.min(prev.bestReact,avgRT) : prev.bestReact),
    }));
    setHistory(prev => [...prev.slice(-19), { score:g.score, acc, avgRT, date: new Date().toLocaleDateString() }]);

    // local leaderboard
    const name = playerName || "Anonymous";
    const entry = { name, score:g.score, mode, acc, avgRT, combo:g.maxCombo, date:new Date().toLocaleDateString() };
    setLocalLB(prev => [...prev, entry].sort((a,b)=>b.score-a.score).slice(0,20));

    // Firebase
    submitToFirebase(entry);
    setScreen("results");
  };

  const submitToFirebase = async (entry) => {
    try {
      await addDoc(collection(db, "leaderboard"), { ...entry, ts: Date.now() });
    } catch (err) { console.warn("Firebase submit failed:", err); }
  };

  const fetchOnlineLB = async () => {
    setLbLoading(true);
    try {
      const q = query(collection(db,"leaderboard"), orderBy("score","desc"), limit(20));
      const snap = await getDocs(q);
      setOnlineLB(snap.docs.map(d => d.data()));
    } catch (err) { console.warn("Firebase fetch failed:", err); }
    setLbLoading(false);
  };

  useEffect(() => { if (tab === "leaderboard") fetchOnlineLB(); }, [tab]);

  // ── Crosshair size based on sensitivity ──
  const crosshairSize = Math.round(12 + (sensitivity / 100) * 16);

  // ─────────────────────────────────────────────
  //  SCREENS
  // ─────────────────────────────────────────────
  if (screen === "countdown") return (
    <div className="fixed inset-0 flex flex-col items-center justify-center" style={{background:T.bg}}>
      <div style={{fontSize:"8rem", color:T.accent, textShadow:`0 0 60px ${T.accent}`, fontWeight:900, lineHeight:1, animation:"cdPop 0.8s ease"}}>
        {countdown}
      </div>
      <div style={{color:"#555", marginTop:"1rem", letterSpacing:"3px", fontSize:"0.9rem"}}>GET READY</div>
      <style>{`@keyframes cdPop{0%{transform:scale(1.5);opacity:0}60%{transform:scale(1);opacity:1}100%{transform:scale(0.95)}}`}</style>
    </div>
  );

  if (screen === "game") return (
    <div className="fixed inset-0 flex flex-col" style={{background:T.bg, userSelect:"none"}}>
      {/* HUD */}
      <div className="flex items-center justify-between px-5 py-2 z-10 shrink-0"
        style={{background:"rgba(0,0,0,0.7)", borderBottom:`1px solid rgba(255,255,255,0.05)`}}>
        <div className="flex gap-5">
          <HudStat label="SCORE"  val={score.toLocaleString()} color={T.accent} />
          <HudStat label="LEVEL"  val={level}  color="#ffe94e" />
          <HudStat label="HITS"   val={hits}   color="#4eff91" />
          {mode === "gridshot" && <HudStat label="ROUNDS" val={gridCleared} color={T.accent2} />}
        </div>
        <div className="text-center">
          {HAS_TIMER && (
            <div style={{color:timeLeft<=10?"#ff4444":T.accent, fontSize:"1.8rem", fontWeight:900, fontFamily:"monospace", textShadow:timeLeft<=10?"0 0 20px #ff4444":"none"}}>
              {fmtTime(timeLeft)}
            </div>
          )}
          {combo > 1 && (
            <div style={{color:"#ffe94e", fontSize:"0.95rem", fontWeight:700, textShadow:"0 0 10px #ffe94e"}}>
              🔥 COMBO ×{combo}
            </div>
          )}
        </div>
        <div className="flex gap-5 items-center">
          <HudStat label="MISSES"    val={`${misses}/${MAX_MISSES}`} color={T.miss} />
          <HudStat label="MAX COMBO" val={maxCombo} color="#a78bfa" />
          <button onClick={endGame}
            style={{background:"rgba(255,255,255,0.06)", border:"1px solid rgba(255,255,255,0.12)", color:"#aaa", padding:"4px 14px", borderRadius:"8px", cursor:"pointer", fontSize:"0.8rem"}}>
            QUIT
          </button>
        </div>
      </div>

      {/* Arena */}
      <div ref={arenaRef} className="flex-1 relative overflow-hidden"
        style={{cursor:`none`}}
        onClick={handleArenaMiss}
        onTouchStart={e => { e.preventDefault(); const t2 = e.touches[0]; const el = document.elementFromPoint(t2.clientX, t2.clientY); if (el === arenaRef.current) registerMiss(); }}
      >
        {/* Custom crosshair */}
        <Crosshair size={crosshairSize} color={T.accent} arenaRef={arenaRef} />

        {missFlash && <div className="absolute inset-0 pointer-events-none z-20" style={{background:`rgba(255,50,50,0.2)`}} />}

        {targets.map(t => {
          const r = t.size;
          const circ = Math.PI * t.size * 2;
          const dashOff = circ * (1 - t.progress);
          const tColor = customColors ? { bg:`rgba(${hexToRgb(T.target)},0.15)`, border:T.target, glow:T.target } : t.color;
          return (
            <div key={t.id}
              onClick={e => hitTarget(e,t)}
              onTouchStart={e => { e.preventDefault(); hitTarget(e,t); }}
              style={{
                position:"absolute", left:t.x-r, top:t.y-r,
                width:r*2, height:r*2, borderRadius:"50%",
                background:tColor.bg,
                border:`2px solid ${tColor.border}`,
                boxShadow:`0 0 ${14+combo*2}px ${tColor.glow}, inset 0 0 10px ${tColor.bg}`,
                cursor:"none", display:"flex", alignItems:"center", justifyContent:"center",
                zIndex:5, touchAction:"none",
              }}
            >
              <svg style={{position:"absolute",inset:0,width:"100%",height:"100%",transform:"rotate(-90deg)"}} viewBox={`0 0 ${r*2} ${r*2}`}>
                <circle cx={r} cy={r} r={r-3} fill="none" strokeWidth="3"
                  strokeDasharray={circ} strokeDashoffset={dashOff}
                  stroke={t.progress > 0.7 ? "#ff4444" : tColor.border}
                  style={{opacity: t.progress > 0.6 ? 1 : 0.5, transition:"stroke 0.1s"}}
                />
              </svg>
              <div style={{width:r*0.35, height:r*0.35, borderRadius:"50%", background:tColor.border, boxShadow:`0 0 8px ${tColor.glow}`}} />
            </div>
          );
        })}

        {floats.map(f => (
          <div key={f.id} style={{
            position:"absolute", left:`${f.x}%`, top:`${f.y}%`,
            color: f.combo>2?"#ffe94e":f.color, fontWeight:900,
            fontSize: f.combo>2?"1.3rem":"1rem",
            pointerEvents:"none", zIndex:30, transform:"translateX(-50%)",
            textShadow:"0 0 10px currentColor",
            animation:"floatUp 0.7s ease forwards",
          }}>{f.text}{f.combo>2?` ×${f.combo}`:""}</div>
        ))}

        <div style={{position:"absolute", bottom:"10px", left:"50%", transform:"translateX(-50%)", color:"rgba(255,255,255,0.12)", fontSize:"0.7rem", letterSpacing:"2px", pointerEvents:"none"}}>
          {MODES.find(m=>m.id===mode)?.icon} {mode.toUpperCase()}
        </div>
      </div>
      <style>{`
        @keyframes floatUp{from{opacity:1;transform:translateX(-50%) translateY(0)}to{opacity:0;transform:translateX(-50%) translateY(-55px)}}
      `}</style>
    </div>
  );

  if (screen === "results") return (
    <div className="fixed inset-0 flex flex-col items-center justify-center p-5 overflow-auto" style={{background:T.bg}}>
      <div style={{maxWidth:"520px", width:"100%"}}>
        <div className="text-center mb-5">
          <div style={{fontSize:"3rem"}}>{results.acc>=90?"🏆":results.acc>=70?"🎯":"💀"}</div>
          <h2 style={{color:T.accent, fontSize:"2rem", fontWeight:900, textShadow:`0 0 20px ${T.accent}`, letterSpacing:"2px"}}>
            {results.acc>=90?"EXCELLENT!":results.acc>=70?"GOOD GAME":"GAME OVER"}
          </h2>
          <div style={{color:"#555", fontSize:"0.8rem", letterSpacing:"2px"}}>{MODES.find(m=>m.id===results.mode)?.label.toUpperCase()} MODE</div>
        </div>

        <div className="text-center p-5 mb-4 rounded-2xl" style={{background:`rgba(${hexToRgb(T.accent)},0.05)`, border:`1px solid rgba(${hexToRgb(T.accent)},0.2)`}}>
          <div style={{color:"#777", fontSize:"0.75rem", letterSpacing:"2px"}}>FINAL SCORE</div>
          <div style={{color:T.accent, fontSize:"3.5rem", fontWeight:900, textShadow:`0 0 30px ${T.accent}`, lineHeight:1.1}}>{results.score.toLocaleString()}</div>
          {results.score >= allStats.bestScore && <div style={{color:"#ffe94e", fontSize:"0.85rem", marginTop:"4px"}}>🥇 New Personal Best!</div>}
        </div>

        <div className="grid grid-cols-3 gap-3 mb-4">
          {[
            {label:"Accuracy",    val:`${results.acc}%`,                     color:"#4eff91"},
            {label:"Avg React",   val:results.avgRT ? fmt(results.avgRT):"—", color:"#ffe94e"},
            {label:"Best Combo",  val:`×${results.combo}`,                   color:"#a78bfa"},
            {label:"Hits",        val:results.hits,                           color:T.accent},
            {label:"Misses",      val:results.misses,                         color:T.miss},
            {label:"Level",       val:results.level,                          color:"#ff6b35"},
          ].map(s => (
            <div key={s.label} className="p-3 rounded-xl text-center" style={{background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)"}}>
              <div style={{color:"#555", fontSize:"0.65rem", letterSpacing:"1px", textTransform:"uppercase"}}>{s.label}</div>
              <div style={{color:s.color, fontSize:"1.3rem", fontWeight:700}}>{s.val}</div>
            </div>
          ))}
        </div>

        <div className="flex gap-3">
          <button onClick={startCountdown} style={{flex:1, padding:"14px", background:T.accent, color:"#0a0a1a", border:"none", borderRadius:"12px", cursor:"pointer", fontWeight:900, fontSize:"1rem", letterSpacing:"1px"}}>
            PLAY AGAIN
          </button>
          <button onClick={()=>setScreen("menu")} style={{flex:1, padding:"14px", background:"rgba(255,255,255,0.06)", color:"#fff", border:"1px solid rgba(255,255,255,0.12)", borderRadius:"12px", cursor:"pointer", fontWeight:700}}>
            MENU
          </button>
        </div>
      </div>
    </div>
  );

  // ── MENU ──
  return (
    <div className="fixed inset-0 overflow-auto" style={{background:T.bg, color:"#fff"}}>
      <div style={{maxWidth:"780px", margin:"0 auto", padding:"20px 14px"}}>

        {/* Header */}
        <div className="text-center mb-5">
          <h1 style={{fontSize:"2.5rem", fontWeight:900, color:T.accent, textShadow:`0 0 30px ${T.accent}`, letterSpacing:"4px"}}>⚡ REFLEX BLITZ</h1>
          <p style={{color:"#444", fontSize:"0.8rem", letterSpacing:"3px"}}>AIM TRAINER</p>
          {playerName && <div style={{color:"#666", fontSize:"0.85rem", marginTop:"4px"}}>Welcome, <span style={{color:T.accent}}>{playerName}</span></div>}
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-4 p-1 rounded-xl overflow-x-auto" style={{background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.06)"}}>
          {["play","leaderboard","stats","settings"].map(t => (
            <button key={t} onClick={()=>setTab(t)}
              style={{flex:1, padding:"9px 6px", borderRadius:"10px", border:"none", cursor:"pointer", fontWeight:700, fontSize:"0.75rem", letterSpacing:"1px", textTransform:"uppercase", whiteSpace:"nowrap", transition:"all 0.2s",
                background: tab===t ? T.accent : "transparent",
                color: tab===t ? "#0a0a1a" : "#555",
              }}>
              {t==="play"?"🎮 Play":t==="leaderboard"?"🏆 Board":t==="stats"?"📊 Stats":"⚙️ Settings"}
            </button>
          ))}
        </div>

        {/* ── PLAY TAB ── */}
        {tab === "play" && (
          <>
            {allStats.bestScore > 0 && (
              <div className="flex items-center justify-between p-4 rounded-xl mb-4" style={{background:"rgba(255,233,78,0.05)", border:"1px solid rgba(255,233,78,0.2)"}}>
                <div>
                  <div style={{color:"#666", fontSize:"0.7rem", letterSpacing:"1px", textTransform:"uppercase"}}>Personal Best</div>
                  <div style={{color:"#ffe94e", fontSize:"1.6rem", fontWeight:900}}>{allStats.bestScore.toLocaleString()}</div>
                </div>
                <div style={{fontSize:"2.5rem"}}>🥇</div>
              </div>
            )}
            <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"2px", textTransform:"uppercase", marginBottom:"8px"}}>Select Mode</div>
            <div className="grid grid-cols-2 gap-2 mb-4" style={{gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))"}}>
              {MODES.map(m => (
                <button key={m.id} onClick={()=>setMode(m.id)}
                  style={{padding:"14px", borderRadius:"14px", border:`1.5px solid`, textAlign:"left", cursor:"pointer", transition:"all 0.2s",
                    borderColor: mode===m.id ? T.accent : "rgba(255,255,255,0.07)",
                    background: mode===m.id ? `rgba(${hexToRgb(T.accent)},0.08)` : "rgba(255,255,255,0.02)",
                    boxShadow: mode===m.id ? `0 0 18px rgba(${hexToRgb(T.accent)},0.15)` : "none",
                  }}>
                  <div style={{fontSize:"1.4rem", marginBottom:"3px"}}>{m.icon}</div>
                  <div style={{color: mode===m.id?T.accent:"#ddd", fontWeight:700, fontSize:"0.9rem"}}>{m.label}</div>
                  <div style={{color:"#444", fontSize:"0.7rem", marginTop:"3px", lineHeight:1.4}}>{m.desc}</div>
                </button>
              ))}
            </div>
            <button onClick={startCountdown}
              style={{width:"100%", padding:"15px", background:`linear-gradient(135deg,${T.accent},${T.accent2})`, color:"#0a0a1a", border:"none", borderRadius:"14px", cursor:"pointer", fontWeight:900, fontSize:"1.1rem", letterSpacing:"2px", boxShadow:`0 0 30px rgba(${hexToRgb(T.accent)},0.3)`, transition:"transform 0.1s"}}
              onMouseEnter={e=>e.currentTarget.style.transform="scale(1.02)"}
              onMouseLeave={e=>e.currentTarget.style.transform="scale(1)"}
            >
              PLAY {MODES.find(m=>m.id===mode)?.label.toUpperCase()}
            </button>
            <button onClick={()=>setShowNameModal(true)} style={{width:"100%", marginTop:"8px", padding:"9px", background:"transparent", border:"1px solid rgba(255,255,255,0.08)", color:"#555", borderRadius:"10px", cursor:"pointer", fontSize:"0.8rem"}}>
              {playerName ? `Playing as ${playerName} · Change` : "Set your name for leaderboard"}
            </button>
          </>
        )}

        {/* ── LEADERBOARD TAB ── */}
        {tab === "leaderboard" && (
          <div>
            <div className="flex gap-2 mb-3">
              {["online","local"].map(lt => (
                <button key={lt} onClick={()=>{ if(lt==="online") fetchOnlineLB(); }}
                  style={{padding:"7px 18px", borderRadius:"8px", border:"1px solid rgba(255,255,255,0.1)", background:"rgba(255,255,255,0.04)", color:"#aaa", cursor:"pointer", fontSize:"0.8rem", fontWeight:600}}>
                  {lt==="online"?"🌐 Online":"💾 Local"}
                </button>
              ))}
            </div>

            <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"2px", marginBottom:"8px"}}>🌐 ONLINE — TOP 20</div>
            {lbLoading ? (
              <div style={{color:"#444", textAlign:"center", padding:"32px"}}>Loading...</div>
            ) : onlineLB.length === 0 ? (
              <div style={{color:"#333", textAlign:"center", padding:"32px"}}>
                <div style={{fontSize:"2.5rem", marginBottom:"8px"}}>🌐</div>
                No online scores yet — or Firebase not configured.
              </div>
            ) : onlineLB.map((e,i) => <LBRow key={i} e={e} i={i} accent={T.accent} />)}

            <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"2px", margin:"16px 0 8px"}}>💾 LOCAL — TOP 20</div>
            {localLB.length === 0 ? (
              <div style={{color:"#333", textAlign:"center", padding:"20px"}}>No local scores yet.</div>
            ) : localLB.map((e,i) => <LBRow key={i} e={e} i={i} accent={T.accent} />)}
          </div>
        )}

        {/* ── STATS TAB ── */}
        {tab === "stats" && (
          <div>
            <div className="grid grid-cols-2 gap-3 mb-5">
              {[
                {label:"Total Games",  val:allStats.totalGames,                     color:T.accent,   icon:"🎮"},
                {label:"Total Hits",   val:allStats.totalHits.toLocaleString(),     color:"#4eff91",  icon:"🎯"},
                {label:"Total Misses", val:allStats.totalMisses.toLocaleString(),   color:"#ff4ef7",  icon:"💀"},
                {label:"Best Score",   val:allStats.bestScore.toLocaleString(),     color:"#ffe94e",  icon:"🏆"},
                {label:"Best Combo",   val:`×${allStats.bestCombo}`,               color:"#a78bfa",  icon:"🔥"},
                {label:"Best Reaction",val:allStats.bestReact?fmt(allStats.bestReact):"—", color:"#ff6b35", icon:"⚡"},
                {label:"Overall Acc",  val:allStats.totalHits+allStats.totalMisses>0?`${Math.round(allStats.totalHits/(allStats.totalHits+allStats.totalMisses)*100)}%`:"—", color:T.accent, icon:"📊"},
              ].map(s => (
                <div key={s.label} className="p-4 rounded-xl" style={{background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)"}}>
                  <div style={{fontSize:"1.2rem", marginBottom:"3px"}}>{s.icon}</div>
                  <div style={{color:"#444", fontSize:"0.65rem", letterSpacing:"1px", textTransform:"uppercase"}}>{s.label}</div>
                  <div style={{color:s.color, fontSize:"1.5rem", fontWeight:900}}>{s.val}</div>
                </div>
              ))}
            </div>

            {history.length >= 2 && (
              <>
                <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"2px", marginBottom:"8px"}}>📈 SCORE OVER LAST {history.length} GAMES</div>
                <div className="rounded-xl p-3 mb-4" style={{background:"rgba(255,255,255,0.02)", border:"1px solid rgba(255,255,255,0.06)"}}>
                  <ResponsiveContainer width="100%" height={140}>
                    <LineChart data={history.map((h,i)=>({g:i+1,...h}))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="g" stroke="#444" tick={{fill:"#444", fontSize:10}} />
                      <YAxis stroke="#444" tick={{fill:"#444", fontSize:10}} />
                      <Tooltip contentStyle={{background:"#111",border:`1px solid ${T.accent}`,borderRadius:"8px",color:T.accent}} />
                      <Line type="monotone" dataKey="score" stroke={T.accent} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"2px", marginBottom:"8px"}}>🎯 ACCURACY & REACTION TIME</div>
                <div className="rounded-xl p-3 mb-4" style={{background:"rgba(255,255,255,0.02)", border:"1px solid rgba(255,255,255,0.06)"}}>
                  <ResponsiveContainer width="100%" height={140}>
                    <LineChart data={history.map((h,i)=>({g:i+1,...h}))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="g" stroke="#444" tick={{fill:"#444", fontSize:10}} />
                      <YAxis stroke="#444" tick={{fill:"#444", fontSize:10}} />
                      <Tooltip contentStyle={{background:"#111",border:"1px solid #4eff91",borderRadius:"8px"}} />
                      <Line type="monotone" dataKey="acc" stroke="#4eff91" strokeWidth={2} dot={false} name="Accuracy %" />
                      <Line type="monotone" dataKey="avgRT" stroke="#ffe94e" strokeWidth={2} dot={false} name="Avg RT (ms)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}

            <button onClick={()=>{setAllStats({totalGames:0,totalHits:0,totalMisses:0,bestScore:0,bestCombo:0,bestReact:null});setHistory([]);}}
              style={{width:"100%", padding:"9px", background:"transparent", border:"1px solid rgba(255,80,80,0.2)", color:"#f44", borderRadius:"10px", cursor:"pointer", fontSize:"0.8rem"}}>
              Reset All Stats
            </button>
          </div>
        )}

        {/* ── SETTINGS TAB ── */}
        {tab === "settings" && (
          <div className="flex flex-col gap-4">
            {/* Theme */}
            <Section title="🎨 Theme">
              <div className="grid grid-cols-5 gap-2">
                {Object.entries(THEMES).map(([k,v]) => (
                  <button key={k} onClick={()=>setTheme(k)}
                    style={{padding:"10px 4px", borderRadius:"10px", border:`2px solid ${theme===k?v.accent:"rgba(255,255,255,0.08)"}`, background: theme===k?`rgba(${hexToRgb(v.accent)},0.1)`:"rgba(255,255,255,0.02)", cursor:"pointer", fontSize:"0.7rem", color:theme===k?v.accent:"#555", fontWeight:600}}>
                    <div style={{width:18,height:18,borderRadius:"50%",background:v.accent,margin:"0 auto 4px",boxShadow:`0 0 8px ${v.accent}`}} />
                    {v.name}
                  </button>
                ))}
              </div>
            </Section>

            {/* Custom target colors */}
            <Section title="🎯 Target Colors">
              <div className="flex items-center gap-3">
                <label style={{color:"#888", fontSize:"0.85rem"}}>Use theme color for all targets</label>
                <Toggle val={customColors} set={setCustomColors} color={T.accent} />
              </div>
            </Section>

            {/* Sound */}
            <Section title="🔊 Audio">
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span style={{color:"#888", fontSize:"0.85rem"}}>Sound Effects</span>
                  <Toggle val={soundOn} set={setSoundOn} color={T.accent} />
                </div>
                <div className="flex items-center justify-between">
                  <span style={{color:"#888", fontSize:"0.85rem"}}>Background Music</span>
                  <Toggle val={musicOn} set={setMusicOn} color={T.accent} />
                </div>
              </div>
            </Section>

            {/* Sensitivity */}
            <Section title="🖱️ Sensitivity & DPI">
              <div className="flex flex-col gap-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <span style={{color:"#888", fontSize:"0.85rem"}}>Sensitivity</span>
                    <span style={{color:T.accent, fontWeight:700, fontSize:"0.85rem"}}>{sensitivity}</span>
                  </div>
                  <input type="range" min="1" max="100" value={sensitivity} onChange={e=>setSensitivity(+e.target.value)}
                    style={{width:"100%", accentColor:T.accent}} />
                  <div className="flex justify-between" style={{color:"#444", fontSize:"0.7rem"}}>
                    <span>Low</span><span>High</span>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span style={{color:"#888", fontSize:"0.85rem"}}>DPI</span>
                    <span style={{color:T.accent, fontWeight:700, fontSize:"0.85rem"}}>{dpi}</span>
                  </div>
                  <input type="range" min="400" max="3200" step="100" value={dpi} onChange={e=>setDpi(+e.target.value)}
                    style={{width:"100%", accentColor:T.accent}} />
                  <div className="flex justify-between" style={{color:"#444", fontSize:"0.7rem"}}>
                    <span>400</span><span>3200</span>
                  </div>
                  <div style={{color:"#555", fontSize:"0.75rem", marginTop:"4px"}}>
                    Effective eDPI: <span style={{color:T.accent}}>{Math.round(dpi * sensitivity / 50)}</span>
                  </div>
                </div>
              </div>
            </Section>

            {/* Name */}
            <Section title="👤 Player Name">
              <div className="flex gap-2">
                <input value={nameInput||playerName} onChange={e=>setNameInput(e.target.value)} placeholder="Your name..."
                  style={{flex:1, background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.1)", color:"#fff", padding:"8px 12px", borderRadius:"8px", outline:"none", fontSize:"0.9rem"}} />
                <button onClick={()=>{ const n=(nameInput||playerName).trim()||"Anonymous"; setPlayerName(n); setNameInput(""); }}
                  style={{padding:"8px 16px", background:T.accent, color:"#0a0a1a", border:"none", borderRadius:"8px", cursor:"pointer", fontWeight:700, fontSize:"0.85rem"}}>
                  Save
                </button>
              </div>
            </Section>
          </div>
        )}
      </div>

      {/* Name Modal */}
      {showNameModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50" style={{background:"rgba(0,0,0,0.85)"}}>
          <div className="p-6 rounded-2xl" style={{background:"#111122", border:"1px solid rgba(255,255,255,0.1)", width:"90%", maxWidth:"340px"}}>
            <div style={{color:"#fff", fontWeight:700, marginBottom:"12px"}}>Set Your Name</div>
            <input value={nameInput} onChange={e=>setNameInput(e.target.value)} placeholder="Enter name..."
              style={{width:"100%", background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.1)", color:"#fff", padding:"10px 14px", borderRadius:"10px", outline:"none", fontSize:"1rem", marginBottom:"12px"}} />
            <div className="flex gap-2">
              <button onClick={()=>setShowNameModal(false)} style={{flex:1,padding:"10px",background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.1)",color:"#aaa",borderRadius:"10px",cursor:"pointer"}}>Cancel</button>
              <button onClick={()=>{ const n=nameInput.trim()||"Anonymous"; setPlayerName(n); localStorage.setItem("rfx_name",n); setShowNameModal(false); }}
                style={{flex:1,padding:"10px",background:T.accent,color:"#0a0a1a",border:"none",borderRadius:"10px",cursor:"pointer",fontWeight:700}}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
//  Sub-components
// ─────────────────────────────────────────────
function HudStat({ label, val, color }) {
  return (
    <div>
      <div style={{color:"#333", fontSize:"0.6rem", letterSpacing:"1px", textTransform:"uppercase"}}>{label}</div>
      <div style={{color, fontSize:"1.1rem", fontWeight:900}}>{val}</div>
    </div>
  );
}

function LBRow({ e, i, accent }) {
  return (
    <div className="flex items-center gap-3 p-3 mb-2 rounded-xl" style={{background:"rgba(255,255,255,0.02)", border:`1px solid ${i===0?"rgba(255,233,78,0.25)":"rgba(255,255,255,0.05)"}`}}>
      <div style={{width:"26px", textAlign:"center", fontSize:i<3?"1.1rem":"0.85rem", color:"#555"}}>
        {i===0?"🥇":i===1?"🥈":i===2?"🥉":`#${i+1}`}
      </div>
      <div className="flex-1 min-w-0">
        <div style={{fontWeight:700, color:i===0?"#ffe94e":"#ddd", fontSize:"0.9rem", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap"}}>{e.name}</div>
        <div style={{color:"#444", fontSize:"0.7rem"}}>{e.mode} · {e.acc}% acc · {e.avgRT?fmt(e.avgRT):"—"} avg · {e.date}</div>
      </div>
      <div style={{color:accent, fontWeight:900, fontSize:"1rem", whiteSpace:"nowrap"}}>{e.score?.toLocaleString()}</div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="rounded-xl p-4" style={{background:"rgba(255,255,255,0.02)", border:"1px solid rgba(255,255,255,0.07)"}}>
      <div style={{color:"#666", fontSize:"0.75rem", letterSpacing:"2px", textTransform:"uppercase", marginBottom:"12px"}}>{title}</div>
      {children}
    </div>
  );
}

function Toggle({ val, set, color }) {
  return (
    <button onClick={()=>set(!val)}
      style={{width:"46px", height:"24px", borderRadius:"12px", border:"none", cursor:"pointer", position:"relative", transition:"background 0.2s",
        background: val ? color : "rgba(255,255,255,0.1)"}}>
      <div style={{position:"absolute", top:"3px", left: val?"23px":"3px", width:"18px", height:"18px", borderRadius:"50%", background:"#fff", transition:"left 0.2s"}} />
    </button>
  );
}

function Crosshair({ size, color, arenaRef }) {
  const [pos, setPos] = useState({x:-100,y:-100});
  useEffect(() => {
    const el = arenaRef.current;
    if (!el) return;
    const onMove = e => {
      const r = el.getBoundingClientRect();
      setPos({x: e.clientX - r.left, y: e.clientY - r.top});
    };
    el.addEventListener("mousemove", onMove);
    return () => el.removeEventListener("mousemove", onMove);
  }, []);
  const h = size/2;
  return (
    <div style={{position:"absolute", left:pos.x, top:pos.y, transform:"translate(-50%,-50%)", pointerEvents:"none", zIndex:50}}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <line x1={h} y1={0}   x2={h} y2={h-4}  stroke={color} strokeWidth="1.5" />
        <line x1={h} y1={h+4} x2={h} y2={size}  stroke={color} strokeWidth="1.5" />
        <line x1={0}   y1={h} x2={h-4} y2={h}   stroke={color} strokeWidth="1.5" />
        <line x1={h+4} y1={h} x2={size} y2={h}  stroke={color} strokeWidth="1.5" />
        <circle cx={h} cy={h} r={2} fill={color} />
      </svg>
    </div>
  );
}

// ─────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────
function hexToRgb(hex) {
  const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return r ? `${parseInt(r[1],16)},${parseInt(r[2],16)},${parseInt(r[3],16)}` : "0,247,255";
}