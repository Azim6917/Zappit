import { useState, useEffect, useRef, useCallback } from "react";

const COLORS = [
  { bg: "rgba(0,247,255,0.15)", border: "#00f7ff", glow: "#00f7ff", text: "#00f7ff" },
  { bg: "rgba(255,78,247,0.15)", border: "#ff4ef7", glow: "#ff4ef7", text: "#ff4ef7" },
  { bg: "rgba(255,233,78,0.15)", border: "#ffe94e", glow: "#ffe94e", text: "#ffe94e" },
  { bg: "rgba(78,255,145,0.15)", border: "#4eff91", glow: "#4eff91", text: "#4eff91" },
  { bg: "rgba(255,107,53,0.15)", border: "#ff6b35", glow: "#ff6b35", text: "#ff6b35" },
];

const MODES = [
  { id: "classic", label: "Classic", icon: "🎯", desc: "Click targets before they vanish. 5 misses = game over." },
  { id: "precision", label: "Precision", icon: "🔬", desc: "Tiny targets, no misses allowed. Pure accuracy." },
  { id: "blitz", label: "Blitz", icon: "⚡", desc: "30 seconds. Click as many as possible." },
  { id: "tracking", label: "Tracking", icon: "👁️", desc: "Targets move. Stay on them!" },
];

const DURATIONS = { classic: null, precision: null, blitz: 30, tracking: null };

function useLocalStorage(key, init) {
  const [val, setVal] = useState(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : init; } catch { return init; }
  });
  const set = useCallback(v => {
    setVal(v);
    try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
  }, [key]);
  return [val, set];
}

const fmt = ms => ms < 1000 ? `${ms}ms` : `${(ms/1000).toFixed(2)}s`;
const pad = n => String(n).padStart(2, "0");
const fmtTime = s => `${pad(Math.floor(s/60))}:${pad(s%60)}`;

export default function App() {
  const [screen, setScreen] = useState("menu"); // menu | countdown | game | results
  const [mode, setMode] = useState("classic");
  const [tab, setTab] = useState("play"); // play | leaderboard | stats
  const [countdown, setCountdown] = useState(3);
  const [targets, setTargets] = useState([]);
  const [score, setScore] = useState(0);
  const [misses, setMisses] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [hits, setHits] = useState(0);
  const [level, setLevel] = useState(1);
  const [timeLeft, setTimeLeft] = useState(30);
  const [floats, setFloats] = useState([]);
  const [missFlash, setMissFlash] = useState(false);
  const [results, setResults] = useState(null);
  const [leaderboard, setLeaderboard] = useLocalStorage("rfx_lb", []);
  const [allStats, setAllStats] = useLocalStorage("rfx_stats", { totalGames:0, totalHits:0, totalMisses:0, bestScore:0, bestCombo:0, bestReact:null });
  const [playerName, setPlayerName] = useState(() => localStorage.getItem("rfx_name") || "");
  const [nameInput, setNameInput] = useState("");
  const [showNameModal, setShowNameModal] = useState(false);

  const arenaRef = useRef(null);
  const gameRef = useRef({ active: false, score:0, misses:0, combo:0, maxCombo:0, hits:0, level:1, reactTimes:[], spawnInterval:1000, lifetime:2000 });
  const spawnTimerRef = useRef(null);
  const timerRef = useRef(null);
  const floatIdRef = useRef(0);
  const targetIdRef = useRef(0);

  const MAX_MISSES = mode === "precision" ? 1 : 5;

  // ── Countdown ──
  useEffect(() => {
    if (screen !== "countdown") return;
    setCountdown(3);
    let n = 3;
    const iv = setInterval(() => {
      n--;
      if (n <= 0) { clearInterval(iv); launchGame(); }
      else setCountdown(n);
    }, 800);
    return () => clearInterval(iv);
  }, [screen]);

  const startCountdown = () => {
    const g = gameRef.current;
    g.active = false; g.score = 0; g.misses = 0; g.combo = 0; g.maxCombo = 0;
    g.hits = 0; g.level = 1; g.reactTimes = [];
    g.spawnInterval = mode === "blitz" ? 700 : mode === "precision" ? 1400 : 1000;
    g.lifetime = mode === "precision" ? 1600 : mode === "blitz" ? 1400 : 2200;
    setScore(0); setMisses(0); setCombo(0); setMaxCombo(0); setHits(0); setLevel(1);
    setTargets([]); setFloats([]);
    setTimeLeft(30);
    setScreen("countdown");
  };

  const launchGame = () => {
    gameRef.current.active = true;
    setScreen("game");
    if (DURATIONS[mode]) {
      setTimeLeft(DURATIONS[mode]);
    }
  };

  // ── Blitz timer ──
  useEffect(() => {
    if (screen !== "game" || !DURATIONS[mode]) return;
    timerRef.current = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) { endGame(); return 0; }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [screen, mode]);

  // ── Spawn loop ──
  useEffect(() => {
    if (screen !== "game") return;
    scheduleSpawn();
    return () => clearTimeout(spawnTimerRef.current);
  }, [screen]);

  const scheduleSpawn = () => {
    spawnTimerRef.current = setTimeout(() => {
      if (!gameRef.current.active) return;
      spawnTarget();
      scheduleSpawn();
    }, gameRef.current.spawnInterval + Math.random() * 300);
  };

  const spawnTarget = () => {
    if (!arenaRef.current || !gameRef.current.active) return;
    const g = gameRef.current;
    const rect = arenaRef.current.getBoundingClientRect();
    const baseSize = mode === "precision" ? 28 : 60;
    const size = Math.max(mode==="precision"?20:32, baseSize - g.level * (mode==="precision"?1:2));
    const pad = size + 16;
    const x = pad + Math.random() * (rect.width - pad * 2);
    const y = pad + Math.random() * (rect.height - pad * 2);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const id = ++targetIdRef.current;
    const spawnTime = Date.now();
    const lifetime = g.lifetime;

    // Tracking mode: give velocity
    const vx = mode === "tracking" ? (Math.random()-0.5)*1.5 : 0;
    const vy = mode === "tracking" ? (Math.random()-0.5)*1.5 : 0;

    const t = { id, x, y, size, color, spawnTime, lifetime, vx, vy, progress: 0 };
    setTargets(prev => [...prev, t]);

    setTimeout(() => {
      setTargets(prev => {
        const still = prev.find(p => p.id === id);
        if (still) {
          registerMiss();
          return prev.filter(p => p.id !== id);
        }
        return prev;
      });
    }, lifetime);
  };

  // Tracking: move targets
  useEffect(() => {
    if (screen !== "game" || mode !== "tracking") return;
    const iv = setInterval(() => {
      if (!arenaRef.current) return;
      const rect = arenaRef.current.getBoundingClientRect();
      setTargets(prev => prev.map(t => {
        let nx = t.x + t.vx * 2;
        let ny = t.y + t.vy * 2;
        let nvx = t.vx, nvy = t.vy;
        if (nx < t.size || nx > rect.width - t.size) nvx = -nvx;
        if (ny < t.size || ny > rect.height - t.size) nvy = -nvy;
        return { ...t, x: nx, y: ny, vx: nvx, vy: nvy };
      }));
    }, 16);
    return () => clearInterval(iv);
  }, [screen, mode]);

  // Progress ring update
  useEffect(() => {
    if (screen !== "game") return;
    const iv = setInterval(() => {
      setTargets(prev => prev.map(t => ({
        ...t, progress: Math.min(1, (Date.now() - t.spawnTime) / t.lifetime)
      })));
    }, 50);
    return () => clearInterval(iv);
  }, [screen]);

  const registerMiss = () => {
    const g = gameRef.current;
    if (!g.active) return;
    g.misses++; g.combo = 0;
    setMisses(g.misses); setCombo(0);
    setMissFlash(true);
    setTimeout(() => setMissFlash(false), 200);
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
    const pts = Math.round((1500 / Math.max(rt, 80)) * Math.max(1, g.combo * 0.5) * g.level);
    g.score += pts;
    setScore(g.score); setHits(g.hits); setCombo(g.combo); setMaxCombo(g.maxCombo);

    if (g.hits % 10 === 0) {
      g.level++;
      g.spawnInterval = Math.max(300, g.spawnInterval - 80);
      g.lifetime = Math.max(700, g.lifetime - 120);
      setLevel(g.level);
      clearTimeout(spawnTimerRef.current);
      scheduleSpawn();
    }

    // Floating text
    const fid = ++floatIdRef.current;
    const rect = arenaRef.current?.getBoundingClientRect();
    const fx = t.x / (rect?.width || 1) * 100;
    const fy = t.y / (rect?.height || 1) * 100;
    setFloats(prev => [...prev, { id: fid, text: `+${pts}`, x: fx, y: fy, combo: g.combo, color: t.color.text }]);
    setTimeout(() => setFloats(prev => prev.filter(f => f.id !== fid)), 700);
  };

  const handleArenaMiss = (e) => {
    if (e.target === arenaRef.current) registerMiss();
  };

  const endGame = () => {
    const g = gameRef.current;
    g.active = false;
    clearTimeout(spawnTimerRef.current);
    clearInterval(timerRef.current);
    setTargets([]);

    const avgRT = g.reactTimes.length ? Math.round(g.reactTimes.reduce((a,b)=>a+b,0)/g.reactTimes.length) : 0;
    const acc = g.hits + g.misses > 0 ? Math.round(g.hits/(g.hits+g.misses)*100) : 0;
    const res = { score: g.score, hits: g.hits, misses: g.misses, combo: g.maxCombo, avgRT, acc, mode, level: g.level };
    setResults(res);

    // Update global stats
    setAllStats(prev => ({
      totalGames: prev.totalGames + 1,
      totalHits: prev.totalHits + g.hits,
      totalMisses: prev.totalMisses + g.misses,
      bestScore: Math.max(prev.bestScore, g.score),
      bestCombo: Math.max(prev.bestCombo, g.maxCombo),
      bestReact: prev.bestReact === null ? avgRT : (avgRT > 0 ? Math.min(prev.bestReact, avgRT) : prev.bestReact),
    }));

    // Leaderboard
    const name = playerName || "Anonymous";
    const entry = { name, score: g.score, mode, acc, avgRT, combo: g.maxCombo, date: new Date().toLocaleDateString() };
    setLeaderboard(prev => [...prev, entry].sort((a,b) => b.score - a.score).slice(0, 20));

    setScreen("results");
  };

  const circum = (size) => Math.PI * size;

  // ── Render ──
  if (screen === "countdown") return (
    <div className="fixed inset-0 flex flex-col items-center justify-center" style={{background:"#0a0a1a"}}>
      <div style={{fontSize:"8rem", color:"#00f7ff", textShadow:"0 0 60px #00f7ff", fontWeight:900, lineHeight:1, animation:"pulse 0.8s ease"}}>
        {countdown === 0 ? "GO!" : countdown}
      </div>
      <div style={{color:"#888", marginTop:"1rem", letterSpacing:"3px", textTransform:"uppercase", fontSize:"0.9rem"}}>Get Ready</div>
      <style>{`@keyframes pulse{0%{transform:scale(1.5);opacity:0}50%{transform:scale(1);opacity:1}100%{transform:scale(0.95);opacity:0.9}}`}</style>
    </div>
  );

  if (screen === "game") return (
    <div className="fixed inset-0 flex flex-col" style={{background:"#08081a", userSelect:"none"}}>
      {/* HUD */}
      <div className="flex items-center justify-between px-6 py-3 z-10" style={{background:"rgba(0,0,0,0.7)", borderBottom:"1px solid rgba(255,255,255,0.05)"}}>
        <div className="flex gap-6">
          <Stat label="SCORE" val={score} color="#00f7ff" />
          <Stat label="LEVEL" val={level} color="#ffe94e" />
          <Stat label="HITS" val={hits} color="#4eff91" />
        </div>
        <div className="text-center">
          {DURATIONS[mode] && (
            <div style={{color: timeLeft<=10?"#ff4444":"#fff", fontSize:"1.8rem", fontWeight:900, fontFamily:"monospace", textShadow: timeLeft<=10?"0 0 20px #ff4444":"none"}}>
              {fmtTime(timeLeft)}
            </div>
          )}
          {combo > 1 && (
            <div style={{color:"#ffe94e", fontSize:"1rem", fontWeight:700, textShadow:"0 0 10px #ffe94e", animation:"comboAnim 0.2s ease"}}>
              🔥 COMBO ×{combo}
            </div>
          )}
        </div>
        <div className="flex gap-6">
          <Stat label="MISSES" val={`${misses}/${MAX_MISSES}`} color="#ff4ef7" />
          <Stat label="MAX COMBO" val={maxCombo} color="#a78bfa" />
          <button onClick={endGame} style={{background:"rgba(255,255,255,0.07)", border:"1px solid rgba(255,255,255,0.15)", color:"#aaa", padding:"4px 14px", borderRadius:"8px", cursor:"pointer", fontSize:"0.8rem"}}>QUIT</button>
        </div>
      </div>

      {/* Arena */}
      <div ref={arenaRef} className="flex-1 relative overflow-hidden" style={{cursor:"crosshair"}} onClick={handleArenaMiss}>
        {/* Miss flash */}
        {missFlash && <div className="absolute inset-0 pointer-events-none z-20" style={{background:"rgba(255,50,50,0.18)"}} />}

        {/* Targets */}
        {targets.map(t => {
          const r = t.size;
          const circ = Math.PI * t.size * 2;
          const dashOffset = circ * (1 - t.progress);
          return (
            <div key={t.id} onClick={e=>hitTarget(e,t)}
              style={{
                position:"absolute", left:t.x-r, top:t.y-r,
                width:r*2, height:r*2, borderRadius:"50%",
                background:t.color.bg,
                border:`2px solid ${t.color.border}`,
                boxShadow:`0 0 ${12+combo*2}px ${t.color.glow}, inset 0 0 12px ${t.color.bg}`,
                cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
                transition:"transform 0.05s",
                zIndex:5,
              }}
              onMouseEnter={e=>e.currentTarget.style.transform="scale(1.12)"}
              onMouseLeave={e=>e.currentTarget.style.transform="scale(1)"}
            >
              {/* SVG ring timer */}
              <svg style={{position:"absolute",inset:0,width:"100%",height:"100%",transform:"rotate(-90deg)"}} viewBox={`0 0 ${r*2} ${r*2}`}>
                <circle cx={r} cy={r} r={r-3} fill="none" strokeWidth="3"
  strokeDasharray={circ} strokeDashoffset={dashOffset}
  stroke={t.progress > 0.7 ? "#ff4444" : t.color.border}
  style={{opacity: t.progress > 0.6 ? 1 : 0.4, transition:"stroke 0.3s"}}
/>
              </svg>
              <div style={{width: r*0.35, height: r*0.35, borderRadius:"50%", background:t.color.border, boxShadow:`0 0 8px ${t.color.glow}`}} />
            </div>
          );
        })}

        {/* Floating scores */}
        {floats.map(f => (
          <div key={f.id} style={{
            position:"absolute", left:`${f.x}%`, top:`${f.y}%`,
            color: f.combo > 2 ? "#ffe94e" : f.color,
            fontWeight:900, fontSize: f.combo > 2 ? "1.3rem":"1rem",
            pointerEvents:"none", zIndex:30, transform:"translateX(-50%)",
            textShadow:`0 0 10px currentColor`,
            animation:"floatUp 0.7s ease forwards",
          }}>{f.text}{f.combo > 2 ? ` ×${f.combo}` : ""}</div>
        ))}

        {/* Crosshair hint */}
        <div style={{position:"absolute", bottom:"12px", left:"50%", transform:"translateX(-50%)", color:"rgba(255,255,255,0.15)", fontSize:"0.75rem", letterSpacing:"2px", pointerEvents:"none"}}>
          {MODES.find(m=>m.id===mode)?.icon} {mode.toUpperCase()} MODE
        </div>
      </div>

      <style>{`
        @keyframes floatUp{from{opacity:1;transform:translateX(-50%) translateY(0)}to{opacity:0;transform:translateX(-50%) translateY(-55px)}}
        @keyframes comboAnim{0%{transform:scale(1.3)}100%{transform:scale(1)}}
      `}</style>
    </div>
  );

  if (screen === "results") return (
    <div className="fixed inset-0 flex flex-col items-center justify-center p-6 overflow-auto" style={{background:"#0a0a1a"}}>
      <div style={{maxWidth:"500px", width:"100%"}}>
        <div className="text-center mb-6">
          <div style={{fontSize:"3rem", marginBottom:"4px"}}>
            {results.acc >= 90 ? "🏆" : results.acc >= 70 ? "🎯" : "💀"}
          </div>
          <h2 style={{color:"#00f7ff", fontSize:"2rem", fontWeight:900, textShadow:"0 0 20px #00f7ff", letterSpacing:"2px"}}>
            {results.acc >= 90 ? "EXCELLENT!" : results.acc >= 70 ? "GOOD GAME" : "GAME OVER"}
          </h2>
          <div style={{color:"#555", fontSize:"0.85rem", letterSpacing:"2px", textTransform:"uppercase"}}>{MODES.find(m=>m.id===results.mode)?.label} Mode</div>
        </div>

        {/* Score highlight */}
        <div className="text-center p-5 mb-4 rounded-2xl" style={{background:"rgba(0,247,255,0.05)", border:"1px solid rgba(0,247,255,0.2)"}}>
          <div style={{color:"#888", fontSize:"0.8rem", letterSpacing:"2px", textTransform:"uppercase"}}>Final Score</div>
          <div style={{color:"#00f7ff", fontSize:"3.5rem", fontWeight:900, textShadow:"0 0 30px #00f7ff", lineHeight:1.1}}>{results.score.toLocaleString()}</div>
          {results.score >= allStats.bestScore && <div style={{color:"#ffe94e", fontSize:"0.85rem", marginTop:"4px"}}>🥇 New Personal Best!</div>}
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-3 gap-3 mb-4">
          {[
            {label:"Accuracy", val:`${results.acc}%`, color:"#4eff91"},
            {label:"Avg React", val: results.avgRT ? fmt(results.avgRT) : "—", color:"#ffe94e"},
            {label:"Best Combo", val:`×${results.combo}`, color:"#a78bfa"},
            {label:"Targets Hit", val:results.hits, color:"#00f7ff"},
            {label:"Misses", val:results.misses, color:"#ff4ef7"},
            {label:"Level", val:results.level, color:"#ff6b35"},
          ].map(s => (
            <div key={s.label} className="p-3 rounded-xl text-center" style={{background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)"}}>
              <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"1px", textTransform:"uppercase", marginBottom:"2px"}}>{s.label}</div>
              <div style={{color:s.color, fontSize:"1.3rem", fontWeight:700}}>{s.val}</div>
            </div>
          ))}
        </div>

        {/* Name input */}
        {!playerName && (
          <div className="mb-4 p-4 rounded-xl" style={{background:"rgba(255,78,247,0.05)", border:"1px solid rgba(255,78,247,0.2)"}}>
            <div style={{color:"#aaa", fontSize:"0.85rem", marginBottom:"8px"}}>Save to leaderboard as:</div>
            <div className="flex gap-2">
              <input value={nameInput} onChange={e=>setNameInput(e.target.value)}
                placeholder="Enter your name..."
                style={{flex:1, background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.15)", color:"#fff", padding:"8px 12px", borderRadius:"8px", outline:"none", fontSize:"0.9rem"}}
              />
              <button onClick={() => {
                const n = nameInput.trim() || "Anonymous";
                setPlayerName(n);
                localStorage.setItem("rfx_name", n);
                setLeaderboard(prev => {
                  const updated = [...prev];
                  if (updated.length > 0) updated[updated.length-1].name = n;
                  return updated.sort((a,b)=>b.score-a.score).slice(0,20);
                });
              }} style={{background:"#ff4ef7", color:"#0a0a1a", border:"none", padding:"8px 16px", borderRadius:"8px", cursor:"pointer", fontWeight:700, fontSize:"0.85rem"}}>
                SAVE
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-3">
          <button onClick={startCountdown} style={{flex:1, background:"#00f7ff", color:"#0a0a1a", border:"none", padding:"14px", borderRadius:"12px", cursor:"pointer", fontWeight:900, fontSize:"1rem", letterSpacing:"1px", boxShadow:"0 0 20px rgba(0,247,255,0.3)"}}>
            PLAY AGAIN
          </button>
          <button onClick={()=>setScreen("menu")} style={{flex:1, background:"rgba(255,255,255,0.07)", color:"#fff", border:"1px solid rgba(255,255,255,0.15)", padding:"14px", borderRadius:"12px", cursor:"pointer", fontWeight:700, fontSize:"1rem"}}>
            MENU
          </button>
        </div>
      </div>
    </div>
  );

  // ── MENU ──
  return (
    <div className="fixed inset-0 overflow-auto" style={{background:"#08081a", color:"#fff"}}>
      <div style={{maxWidth:"700px", margin:"0 auto", padding:"24px 16px"}}>
        {/* Header */}
        <div className="text-center mb-6">
          <h1 style={{fontSize:"2.8rem", fontWeight:900, color:"#00f7ff", textShadow:"0 0 30px #00f7ff", letterSpacing:"4px"}}>⚡ REFLEX BLITZ</h1>
          <p style={{color:"#555", fontSize:"0.85rem", letterSpacing:"2px"}}>AIM TRAINER</p>
          {playerName && <div style={{color:"#888", fontSize:"0.85rem", marginTop:"4px"}}>Welcome back, <span style={{color:"#00f7ff"}}>{playerName}</span></div>}
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-5 p-1 rounded-xl" style={{background:"rgba(255,255,255,0.04)", border:"1px solid rgba(255,255,255,0.06)"}}>
          {["play","leaderboard","stats"].map(t => (
            <button key={t} onClick={()=>setTab(t)}
              style={{flex:1, padding:"10px", borderRadius:"10px", border:"none", cursor:"pointer", fontWeight:700, fontSize:"0.85rem", letterSpacing:"1px", textTransform:"uppercase", transition:"all 0.2s",
                background: tab===t ? "#00f7ff" : "transparent",
                color: tab===t ? "#0a0a1a" : "#666",
                boxShadow: tab===t ? "0 0 14px rgba(0,247,255,0.4)" : "none",
              }}>
              {t === "play" ? "🎮 Play" : t === "leaderboard" ? "🏆 Leaderboard" : "📊 Stats"}
            </button>
          ))}
        </div>

        {tab === "play" && (
          <>
            {/* Best score banner */}
            {allStats.bestScore > 0 && (
              <div className="flex items-center justify-between p-4 rounded-xl mb-5" style={{background:"rgba(255,233,78,0.05)", border:"1px solid rgba(255,233,78,0.2)"}}>
                <div><div style={{color:"#888",fontSize:"0.75rem",letterSpacing:"1px",textTransform:"uppercase"}}>Personal Best</div>
                <div style={{color:"#ffe94e",fontSize:"1.6rem",fontWeight:900}}>{allStats.bestScore.toLocaleString()}</div></div>
                <div style={{fontSize:"2.5rem"}}>🥇</div>
              </div>
            )}

            {/* Mode select */}
            <div style={{color:"#666", fontSize:"0.75rem", letterSpacing:"2px", textTransform:"uppercase", marginBottom:"10px"}}>Select Mode</div>
            <div className="grid grid-cols-2 gap-3 mb-5">
              {MODES.map(m => (
                <button key={m.id} onClick={()=>setMode(m.id)}
                  style={{
                    padding:"16px", borderRadius:"14px", border:`1.5px solid`,
                    borderColor: mode===m.id ? "#00f7ff" : "rgba(255,255,255,0.08)",
                    background: mode===m.id ? "rgba(0,247,255,0.08)" : "rgba(255,255,255,0.02)",
                    cursor:"pointer", textAlign:"left", transition:"all 0.2s",
                    boxShadow: mode===m.id ? "0 0 20px rgba(0,247,255,0.15)" : "none",
                  }}>
                  <div style={{fontSize:"1.5rem", marginBottom:"4px"}}>{m.icon}</div>
                  <div style={{color: mode===m.id?"#00f7ff":"#fff", fontWeight:700, fontSize:"0.95rem"}}>{m.label}</div>
                  <div style={{color:"#555", fontSize:"0.75rem", marginTop:"4px", lineHeight:1.4}}>{m.desc}</div>
                </button>
              ))}
            </div>

            <button onClick={startCountdown}
              style={{width:"100%", padding:"16px", background:"linear-gradient(135deg,#00f7ff,#a78bfa)", color:"#0a0a1a", border:"none", borderRadius:"14px", cursor:"pointer", fontWeight:900, fontSize:"1.1rem", letterSpacing:"2px", boxShadow:"0 0 30px rgba(0,247,255,0.3)", transition:"transform 0.1s"}}
              onMouseEnter={e=>e.currentTarget.style.transform="scale(1.02)"}
              onMouseLeave={e=>e.currentTarget.style.transform="scale(1)"}
            >
              PLAY {MODES.find(m=>m.id===mode)?.label.toUpperCase()}
            </button>

            {/* Name change */}
            <button onClick={()=>setShowNameModal(true)} style={{width:"100%", marginTop:"10px", padding:"10px", background:"transparent", border:"1px solid rgba(255,255,255,0.1)", color:"#666", borderRadius:"10px", cursor:"pointer", fontSize:"0.85rem"}}>
              {playerName ? `Playing as ${playerName} · Change name` : "Set your name for leaderboard"}
            </button>
          </>
        )}

        {tab === "leaderboard" && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <div style={{color:"#666", fontSize:"0.75rem", letterSpacing:"2px", textTransform:"uppercase"}}>Top Scores</div>
              {leaderboard.length > 0 && <button onClick={()=>setLeaderboard([])} style={{color:"#444", fontSize:"0.75rem", background:"none", border:"none", cursor:"pointer"}}>Clear</button>}
            </div>
            {leaderboard.length === 0 ? (
              <div className="text-center py-12" style={{color:"#333"}}>
                <div style={{fontSize:"3rem", marginBottom:"8px"}}>🎯</div>
                <div>No scores yet. Play a game!</div>
              </div>
            ) : leaderboard.map((e, i) => (
              <div key={i} className="flex items-center gap-3 p-3 mb-2 rounded-xl" style={{background:"rgba(255,255,255,0.02)", border:`1px solid ${i===0?"rgba(255,233,78,0.3)":"rgba(255,255,255,0.05)"}`}}>
                <div style={{width:"28px", textAlign:"center", fontSize: i<3?"1.2rem":"0.9rem", color:"#666"}}>
                  {i===0?"🥇":i===1?"🥈":i===2?"🥉":`#${i+1}`}
                </div>
                <div className="flex-1">
                  <div style={{fontWeight:700, color: i===0?"#ffe94e":"#fff", fontSize:"0.95rem"}}>{e.name}</div>
                  <div style={{color:"#444", fontSize:"0.75rem"}}>{e.mode} · {e.acc}% acc · {e.avgRT?fmt(e.avgRT):"—"} avg · {e.date}</div>
                </div>
                <div style={{color:"#00f7ff", fontWeight:900, fontSize:"1.1rem"}}>{e.score.toLocaleString()}</div>
              </div>
            ))}
          </div>
        )}

        {tab === "stats" && (
          <div>
            <div style={{color:"#666", fontSize:"0.75rem", letterSpacing:"2px", textTransform:"uppercase", marginBottom:"12px"}}>Lifetime Stats</div>
            <div className="grid grid-cols-2 gap-3">
              {[
                {label:"Total Games", val:allStats.totalGames, color:"#00f7ff", icon:"🎮"},
                {label:"Total Hits", val:allStats.totalHits.toLocaleString(), color:"#4eff91", icon:"🎯"},
                {label:"Total Misses", val:allStats.totalMisses.toLocaleString(), color:"#ff4ef7", icon:"💀"},
                {label:"Best Score", val:allStats.bestScore.toLocaleString(), color:"#ffe94e", icon:"🏆"},
                {label:"Best Combo", val:`×${allStats.bestCombo}`, color:"#a78bfa", icon:"🔥"},
                {label:"Best Reaction", val: allStats.bestReact ? fmt(allStats.bestReact) : "—", color:"#ff6b35", icon:"⚡"},
                {label:"Overall Acc", val: allStats.totalHits+allStats.totalMisses>0 ? `${Math.round(allStats.totalHits/(allStats.totalHits+allStats.totalMisses)*100)}%` : "—", color:"#00f7ff", icon:"📊"},
              ].map(s => (
                <div key={s.label} className="p-4 rounded-xl" style={{background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)"}}>
                  <div style={{fontSize:"1.3rem", marginBottom:"4px"}}>{s.icon}</div>
                  <div style={{color:"#555", fontSize:"0.7rem", letterSpacing:"1px", textTransform:"uppercase"}}>{s.label}</div>
                  <div style={{color:s.color, fontSize:"1.5rem", fontWeight:900, marginTop:"2px"}}>{s.val}</div>
                </div>
              ))}
            </div>
            {allStats.totalGames > 0 && (
              <button onClick={()=>setAllStats({totalGames:0,totalHits:0,totalMisses:0,bestScore:0,bestCombo:0,bestReact:null})}
                style={{width:"100%", marginTop:"14px", padding:"10px", background:"transparent", border:"1px solid rgba(255,80,80,0.2)", color:"#f44", borderRadius:"10px", cursor:"pointer", fontSize:"0.8rem"}}>
                Reset Lifetime Stats
              </button>
            )}
          </div>
        )}
      </div>

      {/* Name modal */}
      {showNameModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50" style={{background:"rgba(0,0,0,0.8)"}}>
          <div className="p-6 rounded-2xl" style={{background:"#111122", border:"1px solid rgba(255,255,255,0.1)", width:"90%", maxWidth:"360px"}}>
            <div style={{color:"#fff", fontWeight:700, marginBottom:"12px"}}>Your Name</div>
            <input value={nameInput||playerName} onChange={e=>setNameInput(e.target.value)}
              placeholder="Enter your name..."
              style={{width:"100%", background:"rgba(255,255,255,0.05)", border:"1px solid rgba(255,255,255,0.15)", color:"#fff", padding:"10px 14px", borderRadius:"10px", outline:"none", fontSize:"1rem", marginBottom:"12px"}}
            />
            <div className="flex gap-2">
              <button onClick={()=>setShowNameModal(false)} style={{flex:1,padding:"10px",background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",color:"#aaa",borderRadius:"10px",cursor:"pointer"}}>Cancel</button>
              <button onClick={()=>{
                const n=(nameInput||playerName).trim()||"Anonymous";
                setPlayerName(n); localStorage.setItem("rfx_name",n);
                setNameInput(""); setShowNameModal(false);
              }} style={{flex:1,padding:"10px",background:"#00f7ff",color:"#0a0a1a",border:"none",borderRadius:"10px",cursor:"pointer",fontWeight:700}}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, val, color }) {
  return (
    <div>
      <div style={{color:"#444", fontSize:"0.65rem", letterSpacing:"1px", textTransform:"uppercase"}}>{label}</div>
      <div style={{color, fontSize:"1.2rem", fontWeight:900}}>{val}</div>
    </div>
  );
}