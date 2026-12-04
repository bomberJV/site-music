// Background music for the whole site: a slow "command center" ambience, made in the browser
// with Web Audio, so nothing is downloaded. It began on the World Object Tracker (2026-11-30):
// Brandon asked for music like the scale page's among the stars, without its twinkles, that can
// be turned off at any time. The same day he asked for it to carry on through the whole site once
// it is turned on, except in the projects that have sound of their own, with a way to turn it off
// in the corner wherever the Music switch is out of sight.
//
// On December 1, 2026 he asked for it to keep playing with the iPhone's screen off, and to lose
// the glitch heard on changing pages. iPhones stop Web Audio as soon as the screen goes off, but
// let a recording play on, so the music is now made once, offline, into a 104-second loop (the
// four chords, 26 seconds each) and played as a recording. The loop is kept in the browser's
// cache, so it is made once per device. Every rate in it repeats within the loop, and its seam is
// a two-second crossfade, so the loop does not show. Leaving a page by a link now fades it out
// before the browser tears the page down, where the cut used to be heard as a glitch.
//
// theme.js loads this file on every page. It is off until the visitor turns it on with a Music
// switch (any element marked data-music-switch: the homepage tracker's button, the tracker
// page's switch), and the choice is remembered on this device. Browsers let sound start only
// after a click, tap or key, so on a page where the browser holds it back it waits for one.
// The loop's place follows the clock, so each page picks up the progression where the last one
// was. It keeps playing while the page is hidden or the screen is off, with the phone's lock
// screen controls, and fades out while narration or a recording plays on the page.
const siteMusic=(()=>{
  'use strict';
  if(globalThis.siteMusic)return globalThis.siteMusic;
  const KEY='site-music',OLD='tracker-music',level=.55;
  // Projects with sound of their own: no music there.
  const OWN_SOUND=['/projects/play/site-music/','/projects/play/scale/','/projects/play/sound/','/projects/play/sound-of-a-note/','/projects/play/arcade/'];
  const quiet=OWN_SOUND.some(path=>location.pathname.startsWith(path));
  // The music itself is in engine.js (the voices, the chords and their timing), loaded only when
  // the loop has to be made. The project page /projects/play/site-music/ plays the same file live.
  let hold=26;
  const chordCount=4;
  // Everything in it sits under 1.5 kHz, so a low sample rate loses nothing and keeps the file small.
  const projectsIndex=/^\/projects(?:\/index\.html|\/)?$/.test(location.pathname);
  // Read the preference before loading the synth so both stock recordings still
  // work straight from cache, including in a previously opened offline preview.
  const MIX_KEY='site-music-mix-v1';
  function readMix(){try{return localStorage.getItem(MIX_KEY)}catch{return null}}
  let selection=readMix(),refreshTimer=0,silentUrl='';
  const RATE=22050;
  // The file holds the loop three times over (5 minutes 12 seconds). Safari leaves a moment of
  // silence where a recording starts over, so the file is long, to make that rare, and the very
  // end and start of it dip for a twentieth of a second, so the moment is a breath, not a click.
  const REPEAT=3,dip=Math.round(RATE*.05);

  let wanted=false,on=false,narrating=false,corner=null,kept=false;
  let el=null,url='',loaded='',making=null,played=0,lastChord=-1,aimed=-1,leaving=false;
  const seen=new Set();
  try{
    const stored=localStorage.getItem(KEY)??localStorage.getItem(OLD);
    wanted=stored==='on';
  }catch(error){/* storage may be blocked */}
  // iPhones and iPads leave a recording's volume to the buttons on the side: there the music
  // starts and stops without a fade.
  const canFade=(()=>{try{const a=document.createElement('audio');a.volume=.5;return Math.abs(a.volume-.5)<.01}catch(error){return false}})();

  let engine=null;
  function loadEngine(){
    if(globalThis.siteMusicEngine)return Promise.resolve(globalThis.siteMusicEngine);
    return engine??=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/music/engine.js';
      script.onload=()=>globalThis.siteMusicEngine?resolve(globalThis.siteMusicEngine):reject(new Error('No engine'));
      script.onerror=()=>{engine=null;reject(new Error('No engine'))};
      document.head.append(script);
    });
  }
  const wav=samples=>globalThis.siteMusicEngine.wav(samples,RATE);
  // The loop: from this device's cache, or made now and kept there.
  function prepare(){
    if(making)return making;
    const raw=selection;
    making=(async()=>{
      let mix=null;
      if(raw&&raw!=='default'&&raw!=='projects')mix=(await loadEngine()).decodeMix(raw);
      const beat=raw==='projects'||projectsIndex;
      const store=mix?'site-music-custom':beat?'site-music-projects':'site-music';
      const file=mix?'/music/custom-loop-1.wav':beat?'/music/projects-loop-2.wav':'/music/loop-1.wav';
      const signature=mix?JSON.stringify(mix):null;
      let blob=null,cache=null;
      try{
        cache=await caches.open(store);
        const hit=await cache.match(file);
        if(hit&&(!mix||hit.headers.get('X-Site-Mix')===signature))blob=await hit.blob();
      }catch(error){/* no cache here */}
      if(raw!==selection)return;
      if(!blob||blob.size<1000){
        const music=await loadEngine();
        const options=mix??{layers:{beat:beat?1:0}};
        const one=await music.renderLoop({...options,rate:RATE});
        if(raw!==selection)return;
        const all=new Float32Array(one.length*REPEAT);
        for(let i=0;i<REPEAT;i++)all.set(one,i*one.length);
        for(let i=0;i<dip;i++){const u=.5-.5*Math.cos(Math.PI*i/dip);all[i]*=u;all[all.length-1-i]*=u}
        blob=wav(all);
        try{
          if(cache){
            const headers={'Content-Type':'audio/wav'};
            if(mix)headers['X-Site-Mix']=signature;
            await cache.put(file,new Response(blob,{headers}));
            for(const old of await cache.keys())if(new URL(old.url).pathname!==file)await cache.delete(old);
          }
        }catch(error){/* made again next time */}
      }
      if(raw!==selection)return;
      hold=mix?.hold??26;
      url=URL.createObjectURL(blob);
      if(on&&!leaving)start();
    })().catch(()=>{/* The next user gesture can retry. */}).finally(()=>{
      making=null;
      if(on&&!leaving&&!url&&raw!==selection&&!refreshTimer)start();
    });
    return making;
  }

  // A tenth of a second of silence: played in the first tap while the loop is still being made,
  // because iPhones let a recording start later only once it has started in a tap.
  function silence(){
    // A 44-byte header and 4,410 bytes of zeros: written here, as engine.js may not be loaded.
    const bytes=new DataView(new ArrayBuffer(44+RATE/10*2));
    const text=(at,s)=>{for(let i=0;i<s.length;i++)bytes.setUint8(at+i,s.charCodeAt(i))};
    text(0,'RIFF');bytes.setUint32(4,36+RATE/5,true);text(8,'WAVE');text(12,'fmt ');
    bytes.setUint32(16,16,true);bytes.setUint16(20,1,true);bytes.setUint16(22,1,true);
    bytes.setUint32(24,RATE,true);bytes.setUint32(28,RATE*2,true);bytes.setUint16(32,2,true);bytes.setUint16(34,16,true);
    text(36,'data');bytes.setUint32(40,RATE/5,true);
    return URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
  }
  function player(){
    if(el)return el;
    el=new Audio();el.loop=true;el.preload='auto';
    silentUrl=silence();el.src=silentUrl;
    el.addEventListener('playing',()=>{tick();show();session()});
    el.addEventListener('pause',()=>{show();session()});
    return el;
  }
  // Where the loop is by the clock, so the next page carries on from this one.
  const place=()=>(Date.now()/1000)%(hold*chordCount*REPEAT);
  function sync(){
    if(el.readyState>=1)el.currentTime=place();
    else el.addEventListener('loadedmetadata',()=>{if(loaded===url)el.currentTime=place()},{once:true});
  }
  // The chords heard on this page so far.
  function tick(){
    if(!playing())return;
    const now=Math.floor(Date.now()/1000/hold)%chordCount;
    if(now!==lastChord){lastChord=now;played++}
  }

  // A volume ramp, where the volume can be set; `then` runs once it arrives.
  let fadeTo=-1,fadeTimer=0,fadeThen=null;
  function fade(to,seconds,then=null){
    fadeThen=then;
    if(fadeTo===to&&fadeTimer)return;
    clearInterval(fadeTimer);fadeTo=to;
    const from=el.volume,began=performance.now();
    fadeTimer=setInterval(()=>{
      const u=Math.min(1,(performance.now()-began)/(seconds*1000));
      el.volume=Math.max(0,Math.min(1,from+(to-from)*u));
      if(u>=1){clearInterval(fadeTimer);fadeTimer=0;const done=fadeThen;fadeThen=null;done?.()}
    },30);
  }

  // Other sound on the page: narration (narration.js says when it starts and stops) and any
  // recording or video playing. The music's own player is not on the page, so it is not counted.
  function busy(){
    if(narrating)return true;
    for(const m of document.querySelectorAll('audio,video'))if(!m.paused&&!m.ended&&!m.muted&&m.volume>0&&m.currentTime>.05)return true;
    return false;
  }
  // Up to its level, or down and paused: off, or other sound on the page.
  function level_(){
    if(!el||leaving)return;
    const aim=on&&!busy()?1:0;
    aimed=aim*level;
    if(aim){
      if(!url||loaded!==url)return;
      if(el.paused){
        sync();
        if(canFade){clearInterval(fadeTimer);fadeTimer=0;fadeTo=-1;el.volume=0}
        el.play().catch(()=>{/* waiting for a click, tap or key */});
      }
      if(canFade)fade(1,played?1.5:3);
    }else if(!el.paused){
      const pause=()=>{if(!(on&&!busy()))el.pause()};
      if(canFade)fade(0,.5,pause);else el.pause();
    }
  }

  function start(){
    if(!on||quiet||leaving)return false;
    // On iPhones, sound is silenced by the ring/silent switch unless the page asks for playback.
    try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch(error){/* older browsers */}
    const a=player();
    if(url&&loaded!==url){a.src=url;loaded=url}
    if(!url){
      // Still being made: the silence, so this tap counts.
      if(a.paused)a.play().catch(()=>{});
      prepare();
      return true;
    }
    level_();
    return true;
  }
  function stop(){
    aimed=0;
    if(!el||el.paused)return;
    if(canFade)fade(0,1.2,()=>{if(!on)el.pause()});else el.pause();
  }
  function refreshMix(debounce=false){
    const raw=readMix();
    if(raw===selection)return;
    selection=raw;
    if(el){el.pause();el.src=silentUrl}
    if(url)URL.revokeObjectURL(url);
    url=loaded='';lastChord=-1;
    clearTimeout(refreshTimer);refreshTimer=0;
    if(on&&!quiet&&!leaving){
      if(debounce)refreshTimer=setTimeout(()=>{refreshTimer=0;start()},350);
      else start();
    }
  }
  const playing=()=>on&&!!el&&!!url&&loaded===url&&!el.paused;

  // The phone's lock screen and the keyboard's media keys.
  let handled=false;
  function session(){
    const ms=navigator.mediaSession;if(!ms||!el)return;
    try{
      if(playing()&&!ms.metadata&&'MediaMetadata' in globalThis)
        ms.metadata=new MediaMetadata({title:'Command center',artist:'Brandon Huang',album:'Music for the site',artwork:[{src:'/share.png',sizes:'1200x630',type:'image/png'}]});
      ms.playbackState=playing()?'playing':'paused';
      if(!handled){
        handled=true;
        ms.setActionHandler('play',()=>set(true));
        ms.setActionHandler('pause',()=>set(false));
        try{ms.setActionHandler('stop',()=>set(false))}catch(error){/* not offered */}
      }
    }catch(error){/* not offered */}
  }

  // The switches on the page, and the button in the corner.
  function switches(){return document.querySelectorAll('[data-music-switch]')}
  function reflect(){
    for(const el of switches()){
      if(el.type==='checkbox')el.checked=wanted;
      else{
        el.setAttribute('aria-pressed',String(wanted));
        if(el.dataset.on&&el.dataset.off)el.textContent=wanted?el.dataset.on:el.dataset.off;
      }
    }
    show();
  }
  // A switch in the window that can be seen: the homepage's film keeps its tracker in the window,
  // hidden, until the scroll brings it in.
  function inSight(){
    for(const el of seen)if(el.checkVisibility?el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}):true)return true;
    return false;
  }
  function show(){
    if(!corner)return;
    const visible=(wanted||kept)&&!inSight();
    corner.classList.toggle('is-shown',visible);
    corner.toggleAttribute('inert',!visible);
    corner.setAttribute('aria-pressed',String(wanted));
    corner.querySelector('.site-music-label').textContent=wanted?'Music on':'Music off';
    corner.title=wanted?'Turn the music off':'Turn the music back on';
    corner.classList.toggle('is-playing',playing());
    // At the end of the page it moves up, clear of the footer's last links.
    const end=document.documentElement.scrollHeight-(scrollY+innerHeight);
    corner.classList.toggle('is-raised',end<72);
  }
  function set(value,write=true){
    on=wanted=!!value&&!quiet;
    if(write)try{localStorage.setItem(KEY,wanted?'on':'off');localStorage.removeItem(OLD)}catch(error){/* ignore */}
    if(on)start();else stop();
    reflect();
  }
  let watcher=null;
  function watch(el){
    if(el.dataset.musicWired)return;
    el.dataset.musicWired='1';
    if(el.type==='checkbox')el.addEventListener('change',()=>set(el.checked));
    else el.addEventListener('click',()=>set(!wanted));
    watcher?.observe(el);
  }

  // Leaving by a link: fade out first, then go. A page torn down mid-sound is the glitch.
  function leave(href){
    leaving=true;
    let gone=false;const go=()=>{if(gone)return;gone=true;location.assign(href)};
    if(canFade){fade(0,.25,()=>{el.pause();go()})}else{el.pause();setTimeout(go,60)}
    setTimeout(go,600);
  }
  function onLink(event){
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    if(!el||el.paused||leaving)return;
    const a=event.target?.closest?.('a[href]');
    if(!a||a.hasAttribute('download')||(a.target&&a.target!=='_self'))return;
    let to;try{to=new URL(a.href,location.href)}catch(error){return}
    if(!/^https?:$/.test(to.protocol))return;
    // A place on this same page is not leaving it.
    if(to.origin===location.origin&&to.pathname===location.pathname&&to.search===location.search&&to.hash)return;
    event.preventDefault();
    leave(to.href);
  }

  function setup(){
    if(quiet)return;
    if('IntersectionObserver' in globalThis){
      watcher=new IntersectionObserver(entries=>{
        for(const e of entries){if(e.isIntersecting)seen.add(e.target);else seen.delete(e.target)}
        show();
      });
    }
    // The button's styles, unless a page carries them itself (the tracker's offline preview).
    if(!document.querySelector('link[href^="/music/music.css"],style[data-music]')){
      const css=document.createElement('link');css.rel='stylesheet';css.href='/music/music.css';document.head.append(css);
    }
    corner=document.createElement('button');
    corner.type='button';corner.className='site-music';corner.setAttribute('aria-label','Music');
    corner.innerHTML='<span class="site-music-bars" aria-hidden="true"><i></i><i></i><i></i></span><span class="site-music-label">Music on</span>';
    corner.addEventListener('click',()=>{kept=true;set(!wanted)});
    document.body.append(corner);
    for(const el of switches())watch(el);
    // Switches a script adds later.
    new MutationObserver(()=>{for(const el of switches())watch(el)}).observe(document.body,{childList:true,subtree:true});
    let pending=0;
    addEventListener('scroll',()=>{if(!pending)pending=requestAnimationFrame(()=>{pending=0;show()})},{passive:true});
    // And twice a second while it matters: the homepage's film moves on after the scroll stops.
    setInterval(()=>{tick();if((wanted||kept)&&!document.hidden)show()},500);
    // Last of all, so a page's own link handlers have had their say.
    addEventListener('click',onLink);
    reflect();
    if(wanted){
      // Start now if the browser allows it; otherwise at the first click, tap or key.
      on=true;prepare();start();
      const wake=event=>{
        if(event.target?.closest?.('.site-music'))return;
        if(on&&(!el||el.paused||loaded!==url))start();
        if(!on||playing())for(const type of ['pointerdown','keydown','touchend'])removeEventListener(type,wake,true);
      };
      for(const type of ['pointerdown','keydown','touchend'])addEventListener(type,wake,true);
    }
  }

  // Back on the page (after a call, say, which stops it): playing again if it should be.
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshMix();if(on)start()}});
  // Away from the page by any other way: stop at once. Back to a page kept in memory: start again.
  addEventListener('pagehide',()=>{leaving=true;if(el&&!el.paused)el.pause()});
  addEventListener('pageshow',event=>{if(event.persisted){leaving=false;refreshMix();if(on)start()}});
  addEventListener('site-audio',event=>{narrating=!!event.detail?.playing;level_()});
  for(const type of ['play','playing','pause','ended'])document.addEventListener(type,()=>setTimeout(level_,60),true);
  // Turned off in another tab: off here too.
  addEventListener('storage',event=>{
    if(event.key===KEY&&event.newValue==='off'&&wanted)set(false,false);
    if(event.key===MIX_KEY||event.key===null)refreshMix(true);
  });

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();

  return {
    get wanted(){return wanted},
    // Whether it is playing now: turned on, and the browser has let it start.
    get playing(){return playing()},
    // The chords heard on this page so far.
    get chords(){return played},
    // The level it is heading for: 0 while other sound plays on the page.
    get level(){return aimed},
    get quiet(){return quiet},
    set,
  };
})();
globalThis.siteMusic=siteMusic;
