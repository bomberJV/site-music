// The music under this site, taken apart (/projects/play/site-music/). Plays the site's music
// live from /music/engine.js, the same file the site renders its loop from, so each layer can be
// switched off, the chord length and brightness changed, and the result downloaded.
// Brandon, December 1, 2026: "Can you make this into project or a paper" (an interactive project).
(()=>{
  'use strict';
  const E=globalThis.siteMusicEngine;
  const $=id=>document.getElementById(id);
  const play=$('play'),label=$('play-label'),icon=$('play-icon'),lamp=$('lamp'),status=$('status');
  const nowChord=$('now-chord'),nowTime=$('now-time'),canvas=$('spectrum'),ctx=canvas.getContext('2d');
  const chordButtons=[...document.querySelectorAll('[data-chord]')];
  const layerButtons=[...document.querySelectorAll('[data-layer]')];
  const hold=$('hold'),holdOut=$('hold-out'),bright=$('bright'),brightOut=$('bright-out');
  const download=$('download'),downloadStatus=$('download-status');
  if(!E){status.textContent='The music could not load. Reload the page to try again.';play.disabled=true;return}

  let settings=E.preset(true);
  const mixNote=$('mix-note'),customNote=mixNote.textContent;
  function describeMix(raw){
    mixNote.textContent=raw==='default'?'This browser is using the site defaults. Change a control to use your mix across the site.':customNote;
  }
  function saveMix(raw=JSON.stringify(settings)){
    try{localStorage.setItem(E.MIX_KEY,raw);describeMix(raw)}
    catch{mixNote.textContent='Your browser could not save this mix. You can still play it here.'}
  }
  let ac=null,analyser=null,music=null,timer=0,frame=0,playing=false;

  function context(){
    if(ac)return ac;
    const AC=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!AC)return null;
    // On iPhones, sound is silenced by the ring/silent switch unless the page asks for playback.
    try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch(error){/* older browsers */}
    ac=new AC();
    analyser=ac.createAnalyser();analyser.fftSize=16384;analyser.smoothingTimeConstant=.82;analyser.minDecibels=-115;analyser.maxDecibels=-35;
    analyser.connect(ac.destination);
    return ac;
  }
  // Start, from the start of chord `index`.
  function start(index=0){
    if(!context())return;
    ac.resume?.();
    const first=!music;
    if(music)fadeOut(music,.8);
    const at=ac.currentTime+.06;
    music=E.create(ac,{...settings,destination:analyser});
    music.start(at,index*settings.hold,first?4:1.5);
    music.advance(at+2);
    clearInterval(timer);timer=setInterval(()=>music?.advance(ac.currentTime+2),400);
    playing=true;show();
    status.textContent=`Playing from ${E.chords[index].name}. Turn layers off below to hear what each one does.`;
    if(!frame)frame=requestAnimationFrame(draw);
  }
  function fadeOut(m,seconds){
    const t=ac.currentTime,g=m.output.gain;
    g.cancelScheduledValues(t);g.setValueAtTime(g.value,t);g.linearRampToValueAtTime(0,t+seconds);
    m.stop(t+seconds+.05);
    setTimeout(()=>{try{m.output.disconnect()}catch(error){/* gone */}},(seconds+.3)*1000);
  }
  function stop(){
    if(!music)return;
    fadeOut(music,.8);music=null;clearInterval(timer);timer=0;playing=false;show();
    status.textContent='Stopped. Press Play to start again from the first chord.';
  }
  function show(){
    play.setAttribute('aria-pressed',String(playing));
    label.textContent=playing?'Stop':'Play';
    icon.textContent=playing?'■':'▶︎';
    lamp.classList.toggle('on',playing);
    if(!playing){
      nowChord.textContent='READY / PRESS PLAY';
      for(const b of chordButtons){b.removeAttribute('aria-current');b.querySelector('.chord-bar').style.width='0'}
    }
  }

  // The spectrum: how loud each pitch is, 30 Hz to 2 kHz on a log scale, with the notes of the
  // chord that is playing marked over it.
  const LOW=30,HIGH=2000;
  let bins=null,current=0;
  const x=(f,w)=>Math.log(f/LOW)/Math.log(HIGH/LOW)*w;
  function size(){
    const r=canvas.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);
    const w=Math.round(r.width*d),h=Math.round(r.height*d);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    return d;
  }
  function draw(){
    frame=0;
    const d=size(),w=canvas.width,h=canvas.height;
    ctx.clearRect(0,0,w,h);
    // Octave lines.
    ctx.strokeStyle='#22301f';ctx.lineWidth=d;
    for(let f=55;f<HIGH;f*=2){const X=x(f,w);ctx.beginPath();ctx.moveTo(X,0);ctx.lineTo(X,h);ctx.stroke()}
    // Where the music is.
    let into=0,length=settings.hold;
    if(music&&ac){const now=music.at(ac.currentTime);if(now){current=now.index;into=now.into;length=now.hold}}
    // The chord's notes and its root.
    const c=E.chords[current];
    ctx.font=`${9*d}px ui-monospace,monospace`;ctx.textAlign='center';
    // Labels in two staggered rows under the scope's top line, so close notes do not overlap.
    const row=i=>(46+(i%2)*12)*d;
    c.notes.forEach((f,i)=>{
      const X=x(f,w);ctx.strokeStyle='#6f8a4a';ctx.setLineDash([3*d,4*d]);ctx.beginPath();ctx.moveTo(X,row(i)+5*d);ctx.lineTo(X,h-34*d);ctx.stroke();
      ctx.setLineDash([]);ctx.fillStyle='#bbd78c';ctx.fillText(c.labels[i],X,row(i));
    });
    for(const [f,name] of [[c.root,'ROOT'],[c.root*2,''],[c.root*3,'']]){
      const X=x(f,w);ctx.strokeStyle='#e6adbc88';ctx.setLineDash([2*d,4*d]);ctx.beginPath();ctx.moveTo(X,row(0)+5*d);ctx.lineTo(X,h-34*d);ctx.stroke();ctx.setLineDash([]);
      if(name){ctx.fillStyle='#e6adbc';ctx.fillText(name,X,row(0))}
    }
    // The sound itself.
    if(analyser&&playing){
      if(!bins||bins.length!==analyser.frequencyBinCount)bins=new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(bins);
      const hz=ac.sampleRate/analyser.fftSize,top=64*d,bottom=h-34*d,lo=analyser.minDecibels,hi=analyser.maxDecibels;
      ctx.beginPath();ctx.moveTo(0,bottom);
      for(let px=0;px<=w;px+=2*d){
        const f=LOW*Math.pow(HIGH/LOW,px/w),f2=LOW*Math.pow(HIGH/LOW,(px+2*d)/w);
        let peak=-Infinity;for(let b=Math.floor(f/hz);b<=Math.max(Math.floor(f/hz),Math.floor(f2/hz));b++)peak=Math.max(peak,bins[b]??-Infinity);
        const v=Math.max(0,Math.min(1,(peak-lo)/(hi-lo)));
        ctx.lineTo(px,bottom-v*(bottom-top));
      }
      ctx.lineTo(w,bottom);ctx.closePath();
      const fill=ctx.createLinearGradient(0,top,0,bottom);fill.addColorStop(0,'#d8f582cc');fill.addColorStop(1,'#d8f58214');
      ctx.fillStyle=fill;ctx.fill();
      ctx.strokeStyle='#e4f7ab';ctx.lineWidth=1.2*d;ctx.stroke();
    }
    // The chords under the scope.
    if(playing){
      nowChord.textContent=`${c.symbol.toUpperCase()} / ${c.name.toUpperCase()}`;
      nowTime.textContent=`${Math.max(0,Math.ceil(length-into))} S TO THE NEXT CHORD`;
      chordButtons.forEach((b,i)=>{
        if(i===current){b.setAttribute('aria-current','true');b.querySelector('.chord-bar').style.width=`${Math.min(100,into/length*100)}%`}
        else{b.removeAttribute('aria-current');b.querySelector('.chord-bar').style.width='0'}
      });
      frame=requestAnimationFrame(draw);
    }else nowTime.textContent=`${settings.hold} S A CHORD`;
  }
  addEventListener('resize',()=>{if(!frame)draw()});

  play.addEventListener('click',()=>playing?stop():start(0));
  chordButtons.forEach((b,i)=>b.addEventListener('click',()=>{start(i);current=i}));
  // Layers.
  function setLayer(name,on){
    const b=layerButtons.find(x=>x.dataset.layer===name);b.setAttribute('aria-pressed',String(on));
    if(name==='beat')$('beat-state').textContent=on?'On':'Off';
    if(name==='sweep'){settings.sweep=on;music?.setSweep(on)}
    else{settings.layers[name]=on?1:0;music?.setLayer(name,on)}
  }
  layerButtons.forEach(b=>b.addEventListener('click',()=>{
    const on=b.getAttribute('aria-pressed')!=='true';setLayer(b.dataset.layer,on);saveMix();
    if(b.dataset.layer==='beat'){
      status.textContent=on?'Projects beat on.':'Projects beat off. The ambient layers keep their settings.';
      return;
    }
    const left=layerButtons.filter(x=>x.getAttribute('aria-pressed')==='true').map(x=>x.querySelector('b').textContent);
    status.textContent=left.length?`${b.querySelector('b').textContent} ${on?'on':'off'}. Playing: ${left.join(', ')}.`:'Every layer is off: silence. Turn one back on.';
  }));
  $('reset').addEventListener('click',()=>{for(const b of layerButtons)setLayer(b.dataset.layer,true);saveMix();status.textContent='All layers back on.'});
  // Variables.
  const holdText=v=>`${v} seconds`,hzText=v=>`${Number(v).toLocaleString('en-US')} Hz`;
  const percent=v=>Math.round(v*100)+'%';
  function slider(input,output,key,scale,format,apply){
    function showValue(){
      input.value=Math.round(settings[key]*scale);
      output.textContent=format(settings[key]);input.setAttribute('aria-valuetext',output.textContent);
      if(music)apply(music,settings[key]);
      if(input===hold)$('loop-duration').textContent=(settings.hold*E.chords.length)+'-SECOND LOOP';
    }
    input.addEventListener('input',()=>{
      settings[key]=Number(input.value)/scale;showValue();saveMix();
      if(input===hold&&!playing)draw();
    });
    return showValue;
  }
  const sliders=[
    slider(hold,holdOut,'hold',1,holdText,(m,v)=>m.setHold(v)),
    slider(bright,brightOut,'brightness',1,hzText,(m,v)=>m.setBrightness(v)),
    slider($('beat-level'),$('beat-level-out'),'beatLevel',100,percent,(m,v)=>m.setBeatLevel(v)),
    slider($('beat-tone'),$('beat-tone-out'),'beatTone',100,percent,(m,v)=>m.setBeatTone(v))
  ];
  const spacing=$('beat-spacing');
  spacing.addEventListener('change',()=>{
    settings.beatSpacing=Number(spacing.value);
    music?.setBeatSpacing(settings.beatSpacing);saveMix();
  });
  function showSettings(){
    for(const b of layerButtons){
      const name=b.dataset.layer;
      setLayer(name,name==='sweep'?settings.sweep:!!settings.layers[name]);
    }
    for(const update of sliders)update();
    spacing.value=String(settings.beatSpacing);music?.setBeatSpacing(settings.beatSpacing);
    if(!playing)draw();
  }
  function restore(){
    let raw=null;
    try{raw=localStorage.getItem(E.MIX_KEY)}catch{/* Storage is optional. */}
    describeMix(raw);
    if(raw==='default')settings=E.preset(false);
    else{
      const saved=E.decodeMix(raw);
      settings=saved??E.preset(true);
      if(!saved)saveMix('projects');
    }
    showSettings();
  }
  $('defaults').addEventListener('click',()=>{
    settings=E.preset(false);showSettings();saveMix('default');
    status.textContent='Site defaults restored. The homepage plays its original ambient mix.';
  });
  restore();
  addEventListener('pageshow',event=>{if(event.persisted)restore()});
  addEventListener('storage',event=>{if(event.key===E.MIX_KEY||event.key===null)restore()});
  // Download one loop, with the settings as they are.
  download.addEventListener('click',async()=>{
    download.disabled=true;
    const seconds=settings.hold*E.chords.length;
    downloadStatus.textContent=`Making a ${seconds}-second loop. This takes a few seconds…`;
    try{
      const mix={...settings,layers:{...settings.layers}};
      const rate=44100,samples=await E.renderLoop({...mix,rate});
      const url=URL.createObjectURL(E.wav(samples,rate)),a=document.createElement('a');
      a.href=url;a.download=mix.layers.beat&&mix.beatLevel>0?'site-music-projects-mix.wav':'site-music-ambient-mix.wav';
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      downloadStatus.textContent=`Done: ${seconds} seconds, ${(samples.length*2/1048576).toFixed(1)} MB. It loops without a seam in any player that loops without a gap.`;
    }catch(error){downloadStatus.textContent='Your browser could not make the file. Try another browser.'}
    finally{download.disabled=false}
  });
  // Hidden: browsers hold live audio back, so say so; back again, carry on.
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&playing)ac?.resume?.()});
  addEventListener('pagehide',()=>{if(playing)stop()});
  show();
})();
