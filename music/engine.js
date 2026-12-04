// The site's music itself: the voices, the chords and how they are timed. music.js renders it
// into the loop the site plays (it loads this file only when that loop has to be made), and the
// project page that takes it apart (/projects/play/site-music/) plays it live, layer by layer.
// One file for both, so the page plays exactly what the site plays.
const siteMusicEngine=(()=>{
  'use strict';
  if(globalThis.siteMusicEngine)return globalThis.siteMusicEngine;
  // The scale page's chord among the stars first (A minor ninth), then F major ninth, C major
  // ninth and E minor seventh with an added eleventh, each voiced in the same register; the
  // drone's root under each.
  const chords=[
    {name:'A minor 9',symbol:'Am9',root:55,notes:[220,261.63,329.63,392,493.88],labels:['A3','C4','E4','G4','B4']},
    {name:'F major 9',symbol:'Fmaj9',root:43.65,notes:[174.61,220,261.63,329.63,392],labels:['F3','A3','C4','E4','G4']},
    {name:'C major 9',symbol:'Cmaj9',root:65.41,notes:[196,261.63,293.66,329.63,493.88],labels:['G3','C4','D4','E4','B4']},
    {name:'E minor 7 add 11',symbol:'Em7(11)',root:41.2,notes:[164.81,196,246.94,293.66,440],labels:['E3','G3','B3','D4','A4']},
  ];
  const HOLD=26,LEVEL=.55,BRIGHTNESS=950;
  const LAYERS=['chords','drone','pulse','echo','air','beat'];
  const BEAT_LEVEL=.62,BEAT_TONE=.32,BEAT_SPACING=1;
  const MIX_KEY='site-music-mix-v1';
  function preset(beat){
    return {hold:HOLD,brightness:BRIGHTNESS,beatLevel:BEAT_LEVEL,beatTone:BEAT_TONE,
      beatSpacing:BEAT_SPACING,sweep:true,layers:Object.fromEntries(LAYERS.map(n=>[n,n==='beat'?Number(beat):1]))};
  }
  // Only accept values the editor can produce. A damaged or old preference should
  // never determine the size of an offline audio buffer.
  function decodeMix(raw){
    if(raw==='projects')return preset(true);
    if(!raw||raw==='default')return null;
    try{
      const m=JSON.parse(raw);
      const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
      const level=v=>Number.isFinite(v)&&v>=0&&v<=1;
      if(!integer(m.hold,8,40)||!integer(m.brightness,300,2400)||!level(m.beatLevel)||
          !level(m.beatTone)||!integer(m.beatSpacing,0,2)||typeof m.sweep!=='boolean'||
          !LAYERS.every(n=>m.layers?.[n]===0||m.layers?.[n]===1))return null;
      return {hold:m.hold,brightness:m.brightness,beatLevel:m.beatLevel,beatTone:m.beatTone,
        beatSpacing:m.beatSpacing,sweep:m.sweep,layers:Object.fromEntries(LAYERS.map(n=>[n,m.layers[n]]))};
    }catch{return null}
  }
  // A different phrase for each chord. Each entry gives the position in 64 eighths,
  // pitch as a multiple of the bass root, strength, and widest spacing that keeps it.
  // Fractional eighths let the occasional quiet reply sit just behind the grid.
  const malletPhrases=[
    [[2,2,1,2],[7.25,3,.53,0],[13,3,.79,1],[15.15,4,.5,1],[23,2,.53,0],
     [33,2,1,2],[38.2,3,.53,0],[46.25,4,.79,1],[59,2,.79,2]],
    [[4.15,3,.79,1],[12,2,1,2],[20,4,.5,0],[28.25,3,.79,1],[32,4,.5,0],
     [42,2,1,2],[45.15,3,.53,1],[55,2,.53,0],[62,3,.79,1]],
    [[6,2,1,2],[14,3,.53,0],[22.25,4,.79,1],[25,3,.5,0],[36,2,1,2],
     [43.2,3,.53,0],[50,3,.79,1],[53.15,4,.5,1],[60,2,.53,0]],
    [[1,2,.53,0],[8.25,2,.79,1],[17,3,1,2],[26,2,.53,0],[33,4,.79,1],
     [35.2,3,.5,1],[44,3,.53,0],[51,2,1,2],[57.25,3,.5,0]],
  ];

  // The whole graph on any audio context, live or offline. `options`: hold (seconds a chord is
  // held; the loop is four of them and the pulse an eighth of one), brightness (the chords'
  // filter, in Hz), sweep (whether that filter moves), layers (each 1 or 0).
  function create(ac,options={}){
    let hold=options.hold??HOLD,beatSpacing=options.beatSpacing??BEAT_SPACING;
    const sources=[];
    const gain=(v=0)=>{const g=ac.createGain();g.gain.value=v;return g};
    const osc=(type,f,detune=0,at=0)=>{const o=ac.createOscillator();o.type=type;o.frequency.value=f;o.detune.value=detune;o.start(at);return o};
    const filter=(type,f,q=.7)=>{const b=ac.createBiquadFilter();b.type=type;b.frequency.value=f;b.Q.value=q;return b};
    const lfo=(param,rate,depth,at=0)=>{const o=osc('sine',rate,0,at),g=gain(depth);o.connect(g).connect(param);return o};
    // A rate that repeats n times in the loop, so the end of the loop meets its start.
    const per=n=>n/(hold*chords.length);

    const output=gain(LEVEL);
    // A gentle limiter, so nothing stacked ever clips.
    const squash=ac.createDynamicsCompressor();squash.threshold.value=-16;squash.ratio.value=5;
    output.connect(squash).connect(options.destination??ac.destination);
    const layers={};for(const name of LAYERS)layers[name]=gain(options.layers?.[name]??(name==='beat'?0:1));
    // Two sustained oscillators share one mallet envelope. No new nodes per hit.
    const beatLevel=gain(options.beatLevel??BEAT_LEVEL);
    const beatEnvelope=gain(0),beatColor=gain(options.beatTone??BEAT_TONE);
    const beatBody=osc('sine',110),beatOvertone=osc('triangle',220);
    sources.push(beatBody,beatOvertone);
    beatBody.connect(beatEnvelope);
    beatOvertone.connect(beatColor).connect(beatEnvelope);
    beatEnvelope.connect(beatLevel).connect(layers.beat).connect(output);
    // The echo: two taps feeding back softly through a low-pass, for room without a reverb file.
    const echoIn=gain(1),wet=gain(.32),dry=gain(1);
    for(const [time,back] of [[.41,.42],[.67,.33]]){
      const d=ac.createDelay(2);d.delayTime.value=time;const f=filter('lowpass',1500),fb=gain(back);
      echoIn.connect(d);d.connect(f).connect(fb).connect(d);f.connect(wet);
    }
    wet.connect(layers.echo).connect(output);
    // The chords' bus, through a filter that opens and closes twice a loop.
    const pad=gain(1),tone=filter('lowpass',options.brightness??BRIGHTNESS,.6);
    const sweep=gain(options.sweep===false?0:320),sweepRate=osc('sine',per(2));sweepRate.connect(sweep).connect(tone.frequency);sources.push(sweepRate);
    pad.connect(layers.chords).connect(tone);tone.connect(dry).connect(output);tone.connect(echoIn);
    // The drone and the pulse, low and dark.
    const low=gain(1),under=filter('lowpass',240);low.connect(under).connect(output);
    layers.drone.connect(low);layers.pulse.connect(low);
    // A breath of air: noise, faint and dark, rising and falling. Two seconds of it, looped.
    const buf=ac.createBuffer(1,Math.round(ac.sampleRate*2),ac.sampleRate),data=buf.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
    const noise=ac.createBufferSource();noise.buffer=buf;noise.loop=true;noise.start(0);sources.push(noise);
    const nb=filter('bandpass',380,.5),ng=gain(.007);
    const airRates=[lfo(ng.gain,per(5),.004),lfo(nb.frequency,per(3),140)];sources.push(...airRates);
    noise.connect(nb).connect(ng).connect(layers.air).connect(output);
    // The drone's level and the analyser on the project page read the chords from here.
    const starts=[];          // [{at, index}] in the context's time, in order

    // One chord: each note two quiet oscillators a few cents apart, each note swelling on its own,
    // and the root an octave and a fifth under the chords. Fades in over `fade` seconds from `at`.
    function chord(c,at,fade){
      const out=gain(0),voices=[];
      out.gain.setValueAtTime(0,at);out.gain.linearRampToValueAtTime(1,at+fade);
      out.connect(pad);
      c.notes.forEach((f,i)=>{
        const g=gain(.026);voices.push(lfo(g.gain,.025+i*.013,.012,at));
        const a=osc(i%2?'sine':'triangle',f,(i-2)*3,at),b=osc('sine',f,(2-i)*4+3,at);
        a.connect(g);b.connect(g);voices.push(a,b);
        g.connect(out);
      });
      const deep=gain(0);deep.gain.setValueAtTime(0,at);deep.gain.linearRampToValueAtTime(1,at+fade);deep.connect(layers.drone);
      const r=gain(.09);voices.push(lfo(r.gain,.05,.03,at));
      const root=osc('sine',c.root,0,at),fifth=osc('sine',c.root*1.5,2,at),octave=osc('sine',c.root*2,-2,at);
      voices.push(root,fifth,octave);
      root.connect(r);fifth.connect(gain(.4)).connect(r);octave.connect(gain(.3)).connect(r);
      r.connect(deep);
      return {out,deep,voices};
    }
    // The pulse: a soft, low thump, far under the chords, on the root of the chord it falls in.
    function pulse(at){
      let index=starts[0]?.index??0;
      for(const s of starts){if(s.at<=at+1e-6)index=s.index;else break}
      const root=chords[index].root;
      const o=ac.createOscillator(),g=ac.createGain(),f=filter('lowpass',180);
      o.type='sine';o.frequency.setValueAtTime(root*2,at);o.frequency.exponentialRampToValueAtTime(root*1.5,at+.5);
      g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(.05,at+.04);g.gain.exponentialRampToValueAtTime(.0001,at+1.4);
      o.connect(f).connect(g).connect(layers.pulse);o.start(at);o.stop(at+1.5);
    }

    // Timing. `start(at, from, fade)`: the chord that holds at `from` seconds into the progression
    // begins at the context's time `at`, fading in over `fade`; `advance(until)` plans every
    // chord and pulse due before `until`.
    let k=0,nextChord=0,nextBeat=0,beatCursor=0,offset=0,last=null,live=[];
    let planBeat=options.layers?.beat!==undefined;
    function start(at,from=0,fade=4){
      offset=at-from;k=Math.floor(from/hold);
      const index=((k%chords.length)+chords.length)%chords.length;
      starts.push({at,index,gridStart:offset+k*hold,gridHold:hold});
      beatCursor=at;
      last=chord(chords[index],at,fade);live.push(last);
      k++;nextChord=offset+k*hold;
      const beat=hold/8,n=Math.ceil((from-1)/beat-1e-9);
      nextBeat=offset+1+n*beat;
    }
    function advance(until){
      while(nextChord<until){
        const at=nextChord,fade=hold/3,index=((k%chords.length)+chords.length)%chords.length;
        if(last){
          for(const p of [last.out.gain,last.deep.gain]){p.setValueAtTime(1,at);p.linearRampToValueAtTime(0,at+fade)}
          for(const o of last.voices)o.stop(at+fade+.1);
        }
        starts.push({at,index,gridStart:at,gridHold:hold});
        last=chord(chords[index],at,fade);live.push(last);
        k++;nextChord+=hold;
      }
      while(nextBeat<until){pulse(nextBeat);nextBeat+=hold/8}
      if(planBeat)advanceBeat(until);else beatCursor=until;
      // Keep only what can still be heard.
      if(live.length>3)live=live.slice(-3);
      while(starts.length>8)starts.shift();
    }
    // Read the same phrase when rendering a loop or starting halfway through a chord.
    function advanceBeat(until){
      for(let i=0;i<starts.length;i++){
        const chord=starts[i],start=Math.max(beatCursor,chord.at),end=Math.min(until,starts[i+1]?.at??until);
        if(start>=end)continue;
        const eighth=chord.gridHold/64;
        for(const [step,multiple,strength,widest] of malletPhrases[chord.index]){
          const t=chord.gridStart+step*eighth;
          if(widest<beatSpacing||t<start||t>=end)continue;
          const pitch=chords[chord.index].root*multiple;
          beatBody.frequency.setValueAtTime(pitch,t);
          beatOvertone.frequency.setValueAtTime(pitch*2,t);
          const p=beatEnvelope.gain,tail=Math.min(.33,eighth*.88);
          p.setValueAtTime(0,t);
          p.linearRampToValueAtTime(.27*strength,t+.009);
          p.exponentialRampToValueAtTime(.0001,t+tail);
          p.linearRampToValueAtTime(0,t+tail+.006);
        }
      }
      beatCursor=Math.max(beatCursor,until);
    }
    // The chord sounding at the context's time `t`, and how far into it.
    function at(t){
      let s=null;for(const x of starts){if(x.at<=t)s=x;else break}
      return s?{index:s.index,into:t-s.at,hold}:null;
    }
    // Stop everything at `when`.
    function stop(when=ac.currentTime){
      for(const o of [...sources,...live.flatMap(c=>c.voices)])try{o.stop(when)}catch(error){/* already stopped */}
    }
    // A layer in or out, gently.
    function setLayer(name,on,seconds=.4){
      if(name==='beat'&&on)planBeat=true;
      const p=layers[name].gain,t=ac.currentTime;p.cancelScheduledValues(t);p.setValueAtTime(p.value,t);p.linearRampToValueAtTime(on?1:0,t+seconds);
    }
    function setSweep(on){const p=sweep.gain,t=ac.currentTime;p.cancelScheduledValues(t);p.setValueAtTime(p.value,t);p.linearRampToValueAtTime(on?320:0,t+1)}
    function setBrightness(hz){const p=tone.frequency,t=ac.currentTime;p.cancelScheduledValues(t);p.setValueAtTime(p.value,t);p.linearRampToValueAtTime(hz,t+.3)}
    function setBeatParam(param,value){
      const t=ac.currentTime;
      param.cancelScheduledValues(t);param.setValueAtTime(param.value,t);
      param.linearRampToValueAtTime(value,t+.06);
    }
    // A new chord length: from the next chord on. The slow rates follow the new loop.
    function setHold(seconds){
      const now=ac.currentTime,left=nextChord-now;
      hold=seconds;
      if(left>hold)nextChord=now+hold;
      sweepRate.frequency.setValueAtTime(per(2),now);airRates[0].frequency.setValueAtTime(per(5),now);airRates[1].frequency.setValueAtTime(per(3),now);
    }
    return {output,layers,start,advance,at,stop,setLayer,setSweep,setBrightness,setHold,
      setBeatLevel:value=>setBeatParam(beatLevel.gain,value),
      setBeatTone:value=>setBeatParam(beatColor.gain,value),setBeatSpacing:value=>{beatSpacing=value},get hold(){return hold}};
  }

  // One loop, made offline: `rate` samples a second, mono, from the first chord on, with the
  // two seconds after its end crossfaded into its start so it repeats without a seam.
  async function renderLoop(options={}){
    const OAC=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
    if(!OAC)throw new Error('No offline audio');
    const rate=options.rate??22050,hold=options.hold??HOLD,cycle=hold*chords.length,pre=hold,overlap=2;
    const ac=new OAC(1,Math.ceil((pre+cycle+overlap)*rate),rate);
    const music=create(ac,{...options,hold});
    // The last chord first, as the lead-in, so the echo is full when the loop begins.
    music.start(0,-hold,hold/3);
    music.advance(pre+cycle+overlap);
    const done=ac.startRendering();
    const rendered=await (done||new Promise(resolve=>{ac.oncomplete=event=>resolve(event.renderedBuffer)}));
    const data=rendered.getChannelData(0),from=Math.round(pre*rate),size=Math.round(cycle*rate),seam=Math.round(overlap*rate);
    const out=data.slice(from,from+size);
    for(let i=0;i<seam;i++){const u=i/seam;out[i]=data[from+size+i]*(1-u)+data[from+i]*u}
    return out;
  }
  // 16-bit mono WAV.
  function wav(samples,rate){
    const bytes=new DataView(new ArrayBuffer(44+samples.length*2));
    const text=(at,s)=>{for(let i=0;i<s.length;i++)bytes.setUint8(at+i,s.charCodeAt(i))};
    text(0,'RIFF');bytes.setUint32(4,36+samples.length*2,true);text(8,'WAVE');text(12,'fmt ');
    bytes.setUint32(16,16,true);bytes.setUint16(20,1,true);bytes.setUint16(22,1,true);
    bytes.setUint32(24,rate,true);bytes.setUint32(28,rate*2,true);bytes.setUint16(32,2,true);bytes.setUint16(34,16,true);
    text(36,'data');bytes.setUint32(40,samples.length*2,true);
    for(let i=0;i<samples.length;i++){const s=Math.max(-1,Math.min(1,samples[i]));bytes.setInt16(44+i*2,s<0?s*32768:s*32767,true)}
    return new Blob([bytes],{type:'audio/wav'});
  }

  return {chords,HOLD,LEVEL,BRIGHTNESS,BEAT_LEVEL,BEAT_TONE,BEAT_SPACING,LAYERS,MIX_KEY,preset,decodeMix,create,renderLoop,wav};
})();
globalThis.siteMusicEngine=siteMusicEngine;
