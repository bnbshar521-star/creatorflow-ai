(function(){
"use strict";
const MAX=180,W=1280,H=720;
function planFrom(content){
 const raw=String(content||""),candidates=[raw],fenced=raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
 if(fenced)candidates.unshift(fenced[1]);const a=raw.indexOf("{"),b=raw.lastIndexOf("}");
 if(a>=0&&b>a)candidates.push(raw.slice(a,b+1));
 for(const s of candidates){try{const p=JSON.parse(s);if(p&&Array.isArray(p.scenes))return p;}catch{}}
 return null;
}
function check(p){
 if(!p||!Array.isArray(p.scenes)||!p.scenes.length||p.scenes.length>24)throw Error("Storyboard needs 1–24 scenes.");
 let total=0;const scenes=p.scenes.map((s,i)=>{const d=Number(s&&s.duration_seconds);if(!Number.isFinite(d)||d<=0||d>MAX)throw Error("Invalid duration in scene "+(i+1));total+=d;return{d,title:String(s.on_screen_text||s.visuals||("Scene "+(i+1))).slice(0,180),detail:String(s.dialogue_or_voiceover||s.action||"").slice(0,300),visuals:String(s.visuals||"").slice(0,900),camera:String(s.camera||"").slice(0,250),action:String(s.action||"").slice(0,400),caption:String(s.on_screen_text||s.dialogue_or_voiceover||"").slice(0,300),voice:String(s.dialogue_or_voiceover||"").slice(0,1800)};});
 if(total>MAX)throw Error("Browser export is limited to 3 minutes.");return{scenes,total};
}
function wrap(ctx,text,maxWidth,maxLines){
 const words=String(text||"").split(/\s+/),lines=[];let line="";
 for(const word of words){const next=line?line+" "+word:word;if(ctx.measureText(next).width>maxWidth&&line){lines.push(line);line=word;}else line=next;}
 if(line)lines.push(line);return lines.slice(0,maxLines);
}
function draw(ctx,s,i,n,progress,title,image){
 const hue=(224+i*19)%360,g=ctx.createLinearGradient(0,0,W,H);g.addColorStop(0,"hsl("+hue+" 45% 11%)");g.addColorStop(1,"hsl("+((hue+38)%360)+" 48% 23%)");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 if(image){const scale=Math.max(W/image.width,H/image.height),w=image.width*scale,h=image.height*scale;ctx.save();ctx.globalAlpha=.88;ctx.drawImage(image,(W-w)/2,(H-h)/2,w,h);ctx.restore();ctx.fillStyle="rgba(4,8,20,.48)";ctx.fillRect(0,0,W,H);}
 ctx.fillStyle="#f4bd55";ctx.font="600 22px system-ui";ctx.fillText("CREATORFLOW  /  "+(i+1)+" — "+n,82,82);
 ctx.fillStyle="#fff";ctx.font="700 54px system-ui";wrap(ctx,s.title,1080,3).forEach((v,j)=>ctx.fillText(v,82,300+j*72));
 ctx.fillStyle="rgba(255,255,255,.92)";ctx.font="28px system-ui";wrap(ctx,s.detail,1080,2).forEach((v,j)=>ctx.fillText(v,84,535+j*38));
 if(s.caption){ctx.fillStyle="rgba(0,0,0,.64)";ctx.fillRect(60,585,1160,54);ctx.fillStyle="#fff";ctx.font="600 25px system-ui";ctx.textAlign="center";ctx.fillText(s.caption.slice(0,100),W/2,621);ctx.textAlign="left";}
 ctx.fillStyle="rgba(255,255,255,.25)";ctx.fillRect(82,650,1116,8);ctx.fillStyle="#f4bd55";ctx.fillRect(82,650,1116*progress,8);
 ctx.fillStyle="rgba(255,255,255,.8)";ctx.font="18px system-ui";ctx.fillText(String(title||"Storyboard preview").slice(0,90),82,695);
}
function downloadBlob(blob,name){
 const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function subtitleFile(p){
 let offset=0;const rows=[];
 for(const s of p.scenes){const text=(s.caption||s.detail||s.title).replace(/\s+/g," ").trim();if(text)rows.push({start:offset,end:offset+s.d,text});offset+=s.d;}
 const stamp=n=>{const ms=Math.round(n*1000),h=Math.floor(ms/3600000),m=Math.floor(ms%3600000/60000),sec=Math.floor(ms%60000/1000),mill=ms%1000;return [h,m,sec].map(v=>String(v).padStart(2,"0")).join(":")+","+String(mill).padStart(3,"0");};
 return rows.map((r,i)=>(i+1)+"\n"+stamp(r.start)+" --> "+stamp(r.end)+"\n"+r.text).join("\n\n");
}
async function loadImage(dataUrl){
 return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error("Could not load a generated scene image."));img.src=dataUrl;});
}
async function exportWebm(p,status,lang,images,voiceovers){
 const v=check(p);if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw Error("This browser does not support WebM export. Update Chrome and try again.");
 const c=document.createElement("canvas");c.width=W;c.height=H;const x=c.getContext("2d"),stream=c.captureStream(24);
 let audioContext=null,audioDestination=null,rec=null,recorderStarted=false;
 try{
  const mime=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(t=>MediaRecorder.isTypeSupported(t));if(!mime)throw Error("No supported WebM encoder is available.");
  if(voiceovers&&voiceovers.size){const AudioCtx=window.AudioContext||window.webkitAudioContext;if(!AudioCtx)throw Error("This browser does not support audio mixing.");audioContext=new AudioCtx();audioDestination=audioContext.createMediaStreamDestination();for(const track of audioDestination.stream.getAudioTracks())stream.addTrack(track);await audioContext.resume();}
  const chunks=[];
  rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4000000});
  rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
  const done=new Promise((resolve,reject)=>{rec.onstop=()=>resolve(new Blob(chunks,{type:mime}));rec.onerror=()=>reject(Error("Video encoder failed."));});
  let frame=0;const total=Math.round(v.total*24);
  if(audioContext){let offset=0;for(let i=0;i<v.scenes.length;i++){const bytes=voiceovers.get(i);if(bytes){const buffer=await audioContext.decodeAudioData(bytes.slice(0));const source=audioContext.createBufferSource();source.buffer=buffer;source.connect(audioDestination);const startAt=audioContext.currentTime+0.25+offset;source.start(startAt);if(buffer.duration>v.scenes[i].d)source.stop(startAt+v.scenes[i].d);}offset+=v.scenes[i].d;}}
  rec.start(200);recorderStarted=true;
  for(let i=0;i<v.scenes.length;i++){const scene=v.scenes[i],count=Math.max(1,Math.round(scene.d*24));for(let j=0;j<count;j++){draw(x,scene,i,v.scenes.length,(frame+1)/total,p.video_goal||p.title,images.get(i)||null);frame++;if(frame%12===0){status.textContent=(lang==="ar"?"جارٍ التصدير ":"Rendering ")+Math.round(frame/total*100)+"%";await new Promise(r=>setTimeout(r,0));}await new Promise(r=>setTimeout(r,1000/24));}}
  rec.stop();const blob=await done;if(!blob.size)throw Error("The exported video is empty.");
  downloadBlob(blob,"creatorflow-video-"+Date.now()+".webm");status.textContent=(lang==="ar"?"اكتمل التصدير · ":"Export complete · ")+(blob.size/1048576).toFixed(2)+" MB";
 }catch(e){if(recorderStarted&&rec&&rec.state!=="inactive"){try{rec.stop();}catch{}}throw e;
 }finally{stream.getTracks().forEach(t=>t.stop());if(audioContext){try{await audioContext.close();}catch{}}}
}
function attach(container,content,lang,providedPlan,generateImage,generateVoice){
 const p=providedPlan&&Array.isArray(providedPlan.scenes)?providedPlan:planFrom(content);if(!p||container.querySelector(".cf-video-export"))return;
 let validated;try{validated=check(p);}catch{return;}
 const row=document.createElement("div");row.className="cf-video-export";row.style.display="flex";row.style.flexWrap="wrap";row.style.gap="8px";row.style.alignItems="center";
 const images=new Map(),status=document.createElement("span");status.className="cf-video-export-status";status.setAttribute("role","status");
 const imageBtn=document.createElement("button");imageBtn.type="button";imageBtn.className="btn-ghost";imageBtn.textContent=lang==="ar"?"إنشاء صور المشاهد":"Generate scene images";
 imageBtn.title=lang==="ar"?"قد يستهلك رصيد مزوّد الصور المتصل.":"May use credits from your configured image provider.";
 imageBtn.disabled=typeof generateImage!=="function";
 imageBtn.addEventListener("click",async()=>{imageBtn.disabled=true;try{for(let i=0;i<validated.scenes.length;i++){if(images.has(i))continue;status.textContent=(lang==="ar"?"إنشاء صورة المشهد ":"Generating scene image ")+(i+1)+"/"+validated.scenes.length;const s=p.scenes[i];const prompt=[p.visual_style||"Cinematic realistic visual style",p.continuity_rules||"",s.visuals||s.action||s.on_screen_text||("Scene "+(i+1)),s.camera||"", "Wide 16:9 composition, no text, no logos, consistent visual continuity."].filter(Boolean).join(". ").slice(0,1750);const data=await generateImage(prompt);if(!data||!data.image)throw Error(data?.error||"Image generation failed.");const mime=["image/jpeg","image/png","image/webp"].includes(data.mimeType)?data.mimeType:"image/jpeg";images.set(i,await loadImage("data:"+mime+";base64,"+data.image));}status.textContent=lang==="ar"?"اكتملت صور المشاهد.":"Scene images ready.";}catch(e){status.textContent=e.message||"Image generation failed.";}finally{imageBtn.disabled=false;}});
 const voiceovers=new Map();
 const voiceBtn=document.createElement("button");voiceBtn.type="button";voiceBtn.className="btn-ghost";voiceBtn.textContent=lang==="ar"?"إنشاء تعليق صوتي إنجليزي":"Generate English voiceover";voiceBtn.title=lang==="ar"?"يحتاج تفعيل خدمة الصوت وقد يستهلك رصيداً.":"Requires enabled speech service and may use provider credits.";
 voiceBtn.disabled=typeof generateVoice!=="function"||!validated.scenes.some(s=>s.voice.trim());
 voiceBtn.addEventListener("click",async()=>{voiceBtn.disabled=true;try{for(let i=0;i<validated.scenes.length;i++){if(voiceovers.has(i))continue;const textValue=validated.scenes[i].voice.trim();if(!textValue)continue;status.textContent=(lang==="ar"?"إنشاء الصوت للمشهد ":"Generating voice for scene ")+(i+1);voiceovers.set(i,await generateVoice(textValue));}status.textContent=lang==="ar"?"اكتمل التعليق الصوتي.":"Voiceover ready.";}catch(e){status.textContent=e.message||"Voice generation failed.";}finally{voiceBtn.disabled=false;}});
 const exportBtn=document.createElement("button");exportBtn.type="button";exportBtn.className="btn-ghost";exportBtn.textContent=lang==="ar"?"تصدير فيديو WebM":"Export WebM video";
 exportBtn.addEventListener("click",async()=>{exportBtn.disabled=true;try{await exportWebm(p,status,lang,images,voiceovers);}catch(e){status.textContent=e.message||"Export failed";}finally{exportBtn.disabled=false;}});
 const srtBtn=document.createElement("button");srtBtn.type="button";srtBtn.className="btn-ghost";srtBtn.textContent=lang==="ar"?"تنزيل الترجمة SRT":"Download SRT subtitles";
 srtBtn.addEventListener("click",()=>{const blob=new Blob([subtitleFile(validated)],{type:"text/plain;charset=utf-8"});downloadBlob(blob,"creatorflow-subtitles.srt");status.textContent=lang==="ar"?"تم تجهيز ملف الترجمة.":"Subtitle file exported.";});
 row.append(imageBtn,voiceBtn,exportBtn,srtBtn,status);container.appendChild(row);
}
window.CreatorFlowVideoRenderer={attach,validatePlan:check};
})();
