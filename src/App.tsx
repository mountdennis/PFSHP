import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Activity, 
  ArrowRight, 
  Info, 
  Settings2, 
  Droplets, 
  Gauge, 
  Timer, 
  Zap,
  ChevronDown,
  HelpCircle,
  Sparkles,
  BarChart3,
  TrendingUp,
  Share2,
  ExternalLink
} from "lucide-react";
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  AreaChart,
  Area
} from "recharts";
import { NEEDLE_GAUGES, SYRINGE_SIZES } from "./constants";
import { GoogleGenAI } from "@google/genai";

// Initialize Gemini
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export default function App() {
  // --- State ---
  const [viscosity, setViscosity] = useState<number>(1); // mPa.s (cP)
  const [volume, setVolume] = useState<number>(1); // mL
  const [syringeID, setSyringeID] = useState<number>(6.35); // mm
  const [needleGauge, setNeedleGauge] = useState<string>("27G");
  const [needleLength, setNeedleLength] = useState<number>(12.7); // mm (1/2 inch)
  const [taperAngle, setTaperAngle] = useState<number>(0); // degrees
  const [calcMode, setCalcMode] = useState<"time" | "force">("time");
  const [targetTime, setTargetTime] = useState<number>(5); // s
  const [targetForce, setTargetForce] = useState<number>(10); // N
  
  const [aiExplanation, setAiExplanation] = useState<string>("");
  const [isAiLoading, setIsAiLoading] = useState(false);

  // --- Calculations ---
  const needleID = useMemo(() => {
    return NEEDLE_GAUGES.find(g => g.gauge === needleGauge)?.innerDiameterMm || 0.21;
  }, [needleGauge]);

  const calculateResults = (v: number, nID: number, mode: "time" | "force", tT: number, tF: number, angle: number) => {
    const mu = v / 1000; // Pa.s
    const L = needleLength / 1000; // m
    const R0 = (nID / 2) / 1000; // m (Tip radius)
    const V = volume / 1e6; // m^3
    const syringeRadius = (syringeID / 2) / 1000; // m
    const syringeArea = Math.PI * Math.pow(syringeRadius, 2); // m^2

    // Taper physics: R(x) = R0 + x * tan(alpha)
    // DeltaP = integral( (8*mu*Q)/(pi * R(x)^4) ) dx from 0 to L
    // DeltaP = (8*mu*Q / pi) * [ (1/3k) * (1/R0^3 - 1/RL^3) ] where k = tan(alpha)
    const alphaRad = (angle * Math.PI) / 180;
    const k = Math.tan(alphaRad);
    const RL = R0 + L * k;

    const getPressureDropFactor = (flowRate: number) => {
      if (angle === 0) {
        return (8 * mu * L * flowRate) / (Math.PI * Math.pow(R0, 4));
      }
      // Integrated form for tapered tube
      const integralTerm = (1 / (3 * k)) * (1 / Math.pow(R0, 3) - 1 / Math.pow(RL, 3));
      return (8 * mu * flowRate / Math.PI) * integralTerm;
    };

    let q: number;
    let deltaP: number;
    let force: number;
    let time: number;

    if (mode === "time") {
      time = tT;
      q = V / time;
      deltaP = getPressureDropFactor(q);
      force = deltaP * syringeArea;
    } else {
      force = tF;
      deltaP = force / syringeArea;
      // Solving for Q from the integrated form:
      if (angle === 0) {
        q = (deltaP * Math.PI * Math.pow(R0, 4)) / (8 * mu * L);
      } else {
        const integralFactor = (1 / (3 * k)) * (1 / Math.pow(R0, 3) - 1 / Math.pow(RL, 3));
        q = (deltaP * Math.PI) / (8 * mu * integralFactor);
      }
      time = V / q;
    }

    // Shear rate at wall (at the tip, where it's highest): gamma = 4Q / (pi * R0^3)
    const shearRate = (4 * q) / (Math.PI * Math.pow(R0, 3));

    return {
      flowRate: q * 1e6,
      pressureBar: deltaP / 100000,
      forceN: force,
      timeS: time,
      shearRate: shearRate
    };
  };

  const results = useMemo(() => {
    return calculateResults(viscosity, needleID, calcMode, targetTime, targetForce, taperAngle);
  }, [viscosity, volume, syringeID, needleID, needleLength, taperAngle, calcMode, targetTime, targetForce]);

  // --- Chart Data ---
  const gaugeChartData = useMemo(() => {
    const relevantGauges = ["22G", "23G", "25G", "27G", "29G", "30G", "31G"];
    return relevantGauges.map(g => {
      const spec = NEEDLE_GAUGES.find(n => n.gauge === g)!;
      const res = calculateResults(viscosity, spec.innerDiameterMm, calcMode, targetTime, targetForce, taperAngle);
      return {
        gauge: g,
        value: calcMode === "time" ? Number(res.forceN.toFixed(2)) : Number(res.timeS.toFixed(2)),
        isCurrent: g === needleGauge
      };
    });
  }, [viscosity, volume, syringeID, needleLength, taperAngle, calcMode, targetTime, targetForce, needleGauge]);

  const viscosityChartData = useMemo(() => {
    const points = [1, 5, 10, 20, 50, 100];
    if (!points.includes(viscosity)) points.push(viscosity);
    points.sort((a, b) => a - b);

    return points.map(v => {
      const res = calculateResults(v, needleID, calcMode, targetTime, targetForce, taperAngle);
      return {
        viscosity: v,
        value: calcMode === "time" ? Number(res.forceN.toFixed(2)) : Number(res.timeS.toFixed(2)),
        isCurrent: v === viscosity
      };
    });
  }, [volume, syringeID, needleID, needleLength, taperAngle, calcMode, targetTime, targetForce, viscosity]);

  // --- AI Assistant ---
  const getAiInsights = async () => {
    setIsAiLoading(true);
    try {
      const prompt = `
        As a pharmaceutical device engineer, analyze these injection parameters for a pre-filled syringe (PFS):
        - Fluid Viscosity: ${viscosity} mPa.s
        - Needle: ${needleGauge} (${needleID} mm ID at tip), ${needleLength} mm length
        - Taper Angle: ${taperAngle}°
        - Syringe ID: ${syringeID} mm
        - Calculated Force: ${results.forceN.toFixed(2)} N
        - Calculated Injection Time: ${results.timeS.toFixed(2)} s
        - Wall Shear Rate (at tip): ${results.shearRate.toFixed(0)} s⁻¹
        
        Provide a brief (max 3 sentences) technical assessment. 
        Focus on how the taper angle affects the results compared to a standard cylindrical needle.
        Is the force acceptable for manual injection (usually < 20N)? 
        Is the shear rate a concern for protein stability (usually > 10^5 s⁻¹)?
      `;
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
      });
      setAiExplanation(response.text || "No insights available.");
    } catch (err) {
      setAiExplanation("Failed to get AI insights. Please check your connection.");
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F5] text-[#1A1A1A] font-sans selection:bg-emerald-100">
      {/* Header */}
      <header className="bg-white border-b border-black/5 px-6 py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-emerald-200">
            <Activity size={24} />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">PFS Flow Engine</h1>
            <p className="text-xs text-neutral-500 font-medium uppercase tracking-wider">Hagen-Poiseuille Calculator</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <button 
            onClick={getAiInsights}
            disabled={isAiLoading}
            className="flex items-center gap-2 px-4 py-2 bg-neutral-900 text-white rounded-full text-sm font-medium hover:bg-neutral-800 transition-colors disabled:opacity-50"
          >
            {isAiLoading ? <Sparkles className="animate-pulse" size={16} /> : <Sparkles size={16} />}
            AI Insights
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Inputs */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* Syringe & Fluid Section */}
          <section className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
            <div className="flex items-center gap-2 mb-6">
              <Droplets className="text-emerald-600" size={20} />
              <h2 className="font-semibold">Syringe & Fluid</h2>
            </div>
            
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2">Syringe Geometry</label>
                <div className="relative">
                  <select 
                    value={syringeID}
                    onChange={(e) => setSyringeID(Number(e.target.value))}
                    className="w-full bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  >
                    {SYRINGE_SIZES.map(s => (
                      <option key={s.label} value={s.idMm}>{s.label}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2">Viscosity (mPa·s)</label>
                  <input 
                    type="number"
                    value={viscosity}
                    onChange={(e) => setViscosity(Number(e.target.value))}
                    className="w-full bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2">Volume (mL)</label>
                  <input 
                    type="number"
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="w-full bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Needle Section */}
          <section className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
            <div className="flex items-center gap-2 mb-6">
              <Settings2 className="text-emerald-600" size={20} />
              <h2 className="font-semibold">Needle Specifications</h2>
            </div>
            
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2">Gauge (ISO)</label>
                  <div className="relative">
                    <select 
                      value={needleGauge}
                      onChange={(e) => setNeedleGauge(e.target.value)}
                      className="w-full bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all"
                    >
                      {NEEDLE_GAUGES.map(g => (
                        <option key={g.gauge} value={g.gauge}>{g.gauge}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2">Length (mm)</label>
                  <input 
                    type="number"
                    value={needleLength}
                    onChange={(e) => setNeedleLength(Number(e.target.value))}
                    className="w-full bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  />
                </div>
              </div>
              
              <div>
                <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2">Taper Angle (°)</label>
                <div className="flex items-center gap-4">
                  <input 
                    type="range" 
                    min="0" 
                    max="0.7" 
                    step="0.05"
                    value={taperAngle}
                    onChange={(e) => setTaperAngle(Number(e.target.value))}
                    className="flex-1 accent-emerald-600"
                  />
                  <span className="w-12 text-right font-mono font-bold text-sm">{taperAngle}°</span>
                </div>
                <p className="text-[10px] text-neutral-400 mt-1 italic">
                  Integrated radius: R(x) = R_tip + x·tan(α)
                </p>
              </div>

              <div className="p-3 bg-emerald-50 rounded-lg flex items-start gap-3">
                <Info className="text-emerald-600 shrink-0 mt-0.5" size={16} />
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Inner Diameter for <span className="font-bold">{needleGauge}</span> is approximately <span className="font-bold">{needleID} mm</span>.
                </p>
              </div>
            </div>
          </section>

          {/* Mode Selection */}
          <section className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2">
                <Zap className="text-emerald-600" size={20} />
                <h2 className="font-semibold">Calculation Mode</h2>
              </div>
              <div className="flex bg-neutral-100 p-1 rounded-lg">
                <button 
                  onClick={() => setCalcMode("time")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${calcMode === "time" ? "bg-white shadow-sm text-emerald-600" : "text-neutral-500"}`}
                >
                  By Time
                </button>
                <button 
                  onClick={() => setCalcMode("force")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${calcMode === "force" ? "bg-white shadow-sm text-emerald-600" : "text-neutral-500"}`}
                >
                  By Force
                </button>
              </div>
            </div>

            {calcMode === "time" ? (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                key="time-input"
              >
                <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 text-center">Target Injection Time (s)</label>
                <div className="flex items-center gap-4">
                  <input 
                    type="range" 
                    min="1" 
                    max="60" 
                    step="0.5"
                    value={targetTime}
                    onChange={(e) => setTargetTime(Number(e.target.value))}
                    className="flex-1 accent-emerald-600"
                  />
                  <span className="w-16 text-center font-mono font-bold text-lg">{targetTime}s</span>
                </div>
              </motion.div>
            ) : (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                key="force-input"
              >
                <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 text-center">Applied Plunger Force (N)</label>
                <div className="flex items-center gap-4">
                  <input 
                    type="range" 
                    min="1" 
                    max="50" 
                    step="1"
                    value={targetForce}
                    onChange={(e) => setTargetForce(Number(e.target.value))}
                    className="flex-1 accent-emerald-600"
                  />
                  <span className="w-16 text-center font-mono font-bold text-lg">{targetForce}N</span>
                </div>
              </motion.div>
            )}
          </section>
        </div>

        {/* Right Column: Results & Charts */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Main Results Dashboard */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* Primary Result Card */}
            <div className="bg-white rounded-3xl p-8 shadow-sm border border-black/5 flex flex-col justify-between relative overflow-hidden group">
              <div className="absolute -right-4 -top-4 w-24 h-24 bg-emerald-50 rounded-full group-hover:scale-110 transition-transform duration-500" />
              <div>
                <p className="text-xs font-bold text-neutral-400 uppercase tracking-widest mb-4">
                  {calcMode === "time" ? "Required Plunger Force" : "Resulting Injection Time"}
                </p>
                <div className="flex items-baseline gap-2">
                  <span className="text-6xl font-light tracking-tighter text-emerald-600">
                    {calcMode === "time" ? results.forceN.toFixed(1) : results.timeS.toFixed(1)}
                  </span>
                  <span className="text-xl font-medium text-neutral-400">{calcMode === "time" ? "N" : "s"}</span>
                </div>
              </div>
              <div className="mt-8 pt-6 border-t border-neutral-100">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-neutral-500">Pressure Drop</span>
                  <span className="font-mono font-bold">{results.pressureBar.toFixed(2)} bar</span>
                </div>
              </div>
            </div>

            {/* Secondary Stats */}
            <div className="space-y-6">
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600">
                    <Timer size={18} />
                  </div>
                  <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">Flow Rate</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-semibold">{results.flowRate.toFixed(3)}</span>
                  <span className="text-sm text-neutral-400 font-medium">mL/s</span>
                </div>
              </div>

              <div className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600">
                    <Gauge size={18} />
                  </div>
                  <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">Wall Shear Rate</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-semibold">{results.shearRate.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                  <span className="text-sm text-neutral-400 font-medium">s⁻¹</span>
                </div>
              </div>
            </div>
          </div>

          {/* AI Insights Panel */}
          <AnimatePresence>
            {aiExplanation && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-neutral-900 text-white rounded-3xl p-8 relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 p-6 opacity-10">
                  <Sparkles size={120} />
                </div>
                <div className="relative z-10">
                  <div className="flex items-center gap-2 mb-4 text-emerald-400">
                    <Sparkles size={20} />
                    <h3 className="font-semibold tracking-tight">Engineering Insights</h3>
                  </div>
                  <p className="text-neutral-300 leading-relaxed text-lg italic font-serif">
                    "{aiExplanation}"
                  </p>
                  <div className="mt-6 flex gap-4">
                    <div className="px-3 py-1 bg-white/10 rounded-full text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                      Gemini 3 Flash
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Visualizations Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
              <div className="flex items-center gap-2 mb-6">
                <BarChart3 className="text-emerald-600" size={20} />
                <h2 className="font-semibold">Needle Gauge Sensitivity</h2>
              </div>
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={gaugeChartData}>
                    <defs>
                      <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                    <XAxis 
                      dataKey="gauge" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 10, fill: '#888' }} 
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 10, fill: '#888' }} 
                      label={{ value: calcMode === "time" ? 'Force (N)' : 'Time (s)', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#888' } }}
                    />
                    <Tooltip 
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                      labelStyle={{ fontWeight: 'bold', marginBottom: '4px' }}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="value" 
                      stroke="#10b981" 
                      strokeWidth={2}
                      fillOpacity={1} 
                      fill="url(#colorValue)" 
                      activeDot={{ r: 6, fill: '#10b981', stroke: '#fff', strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[10px] text-neutral-400 mt-4 text-center uppercase tracking-widest font-bold">
                Impact of Needle Gauge on {calcMode === "time" ? "Force" : "Time"}
              </p>
            </section>

            <section className="bg-white rounded-2xl p-6 shadow-sm border border-black/5">
              <div className="flex items-center gap-2 mb-6">
                <TrendingUp className="text-emerald-600" size={20} />
                <h2 className="font-semibold">Viscosity Impact</h2>
              </div>
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={viscosityChartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                    <XAxis 
                      dataKey="viscosity" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 10, fill: '#888' }} 
                      label={{ value: 'mPa·s', position: 'insideBottomRight', offset: -5, style: { fontSize: 10, fill: '#888' } }}
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 10, fill: '#888' }} 
                    />
                    <Tooltip 
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="value" 
                      stroke="#10b981" 
                      strokeWidth={3}
                      dot={{ r: 4, fill: '#10b981', stroke: '#fff', strokeWidth: 2 }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[10px] text-neutral-400 mt-4 text-center uppercase tracking-widest font-bold">
                Linear Relationship: Viscosity vs {calcMode === "time" ? "Force" : "Time"}
              </p>
            </section>
          </div>

          {/* Hosting & Sharing Info */}
          <section className="bg-emerald-900 text-white rounded-3xl p-8 shadow-xl relative overflow-hidden">
            <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-emerald-800 rounded-full opacity-20" />
            <div className="relative z-10">
              <div className="flex items-center gap-3 mb-6">
                <Share2 size={24} className="text-emerald-400" />
                <h2 className="text-xl font-bold tracking-tight">Bereit zum Teilen?</h2>
              </div>
              <p className="text-emerald-100/80 mb-8 leading-relaxed">
                Diese App läuft aktuell in deiner Entwicklungsumgebung. Um sie für Kollegen oder Kunden verfügbar zu machen, hast du mehrere Möglichkeiten:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white/10 p-5 rounded-2xl border border-white/10">
                  <h3 className="font-bold mb-2 flex items-center gap-2">
                    <Activity size={16} className="text-emerald-400" />
                    AI Studio Share
                  </h3>
                  <p className="text-xs text-emerald-100/60 leading-normal">
                    Klicke oben rechts auf "Share", um einen öffentlichen Link zur App zu generieren. Ideal für schnelles Feedback.
                  </p>
                </div>
                <div className="bg-white/10 p-5 rounded-2xl border border-white/10">
                  <h3 className="font-bold mb-2 flex items-center gap-2">
                    <ExternalLink size={16} className="text-emerald-400" />
                    Profi-Hosting
                  </h3>
                  <p className="text-xs text-emerald-100/60 leading-normal">
                    Exportiere den Code als ZIP oder nach GitHub (über das Menü links). Du kannst ihn dann auf Plattformen wie Vercel oder Netlify hosten.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Formula Reference */}
          <section className="bg-white rounded-2xl p-8 shadow-sm border border-black/5">
            <div className="flex items-center gap-2 mb-6">
              <HelpCircle className="text-neutral-400" size={20} />
              <h2 className="font-semibold">Hagen-Poiseuille Physics</h2>
            </div>
            <div className="space-y-6">
              <div className="bg-neutral-50 p-6 rounded-xl flex flex-col items-center justify-center gap-4">
                <div className="text-center">
                  <p className="text-[10px] text-neutral-400 uppercase font-bold mb-1">Standard (Cylindrical)</p>
                  <code className="text-lg font-mono text-neutral-800">
                    ΔP = (8 · μ · L · Q) / (π · R⁴)
                  </code>
                </div>
                <div className="w-full h-px bg-neutral-200" />
                <div className="text-center">
                  <p className="text-[10px] text-neutral-400 uppercase font-bold mb-1">Tapered (Integrated)</p>
                  <code className="text-lg font-mono text-neutral-800">
                    ΔP = (8μQ/π) · [ (1/3k) · (1/R₀³ - 1/R_L³) ]
                  </code>
                  <p className="text-[10px] text-neutral-500 mt-1 font-mono">k = tan(α), R_L = R₀ + L·k</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-8 gap-y-4 text-sm">
                <div className="flex justify-between border-b border-neutral-100 pb-2">
                  <span className="text-neutral-500">ΔP</span>
                  <span className="font-medium">Pressure Drop</span>
                </div>
                <div className="flex justify-between border-b border-neutral-100 pb-2">
                  <span className="text-neutral-500">μ</span>
                  <span className="font-medium">Dynamic Viscosity</span>
                </div>
                <div className="flex justify-between border-b border-neutral-100 pb-2">
                  <span className="text-neutral-500">L</span>
                  <span className="font-medium">Needle Length</span>
                </div>
                <div className="flex justify-between border-b border-neutral-100 pb-2">
                  <span className="text-neutral-500">Q</span>
                  <span className="font-medium">Flow Rate</span>
                </div>
                <div className="flex justify-between border-b border-neutral-100 pb-2">
                  <span className="text-neutral-500">R</span>
                  <span className="font-medium">Needle Inner Radius</span>
                </div>
              </div>
            </div>
          </section>

        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-6 py-12 text-center">
        <p className="text-xs text-neutral-400 font-medium tracking-widest uppercase">
          &copy; 2026 PFS Flow Engine &bull; Medical Device Engineering Tool
        </p>
      </footer>
    </div>
  );
}
