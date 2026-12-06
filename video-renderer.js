(function(){
"use strict";
const MAX=180, W=1280, H=720;
function planFrom(content){
 const raw=String(content||""), candidates=[raw], fenced=raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
 if(fenced)candidates.unshift(fenced[1]); const a=raw.indexOf("{"),b=raw.lastIndexOf("}");
 if(a>=0&&b>a)candidates.push(raw.slice(a,b+1));
 for(const s of candidates){try{const p=JSON.parse(s);if(p&&Array.isArray(p.scenes))return p;}catch{}}
 return null;
}
function check(p){
 if(!p||!Array.isArray(p.scenes)||!p.scenes.length||p.scenes.length>24)throw Error("Storyboard needs 1–24 scenes.");
 let total=0;const scenes=p.scenes.map((s,i)=>{const d=Number(s&&s.duration_seconds);if(!Number.isFinite(d)||d<=0||d>MAX)throw Error("Invalid duration in scene "+(i+1));total+=d;return{d,title:String(s.on_screen_text||s.visuals||("Scene "+(i+1))).slice(0,180),detail:String(s.dialogue_or_voiceover||s.action||"").slice(0,300)};});
 if(total>MAX)throw Error("Browser export is limited to 3 minutes.");return{scenes,total};
}
function draw(ctx,s,i,n,progress,title){
 const hue=(224+i*19)%360,g=ctx.createLinearGradient(0,0,W,H);g.addColorStop(0,"hsl("+hue+" 45% 11%)");g.addColorStop(1,"hsl("+((hue+38)%360)+" 48% 23%)");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 ctx.fillStyle="#f4bd55";ctx.font="600 22px system-ui";ctx.fillText("CREATORFLOW  /  "+(i+1)+" — "+n,82,82);
 ctx.fillStyle="#fff";ctx.font="700 54px system-ui";const words=s.title.split(/\s+/),lines=[];let line="";
 for(const word of words){const test=line?line+" "+word:word;if(ctx.measureText(test).width>1080&&line){lines.push(line);line=word;}else line=test;}if(line)lines.push(line);
 lines.slice(0,3).forEach((v,j)=>ctx.fillText(v,82,300+j*72));
 ctx.fillStyle="rgba(255,255,255,.8)";ctx.font="28px system-ui";ctx.fillText(s.detail.slice(0,100),84,555);
 ctx.fillStyle="rgba(255,255,255,.2)";ctx.fillRect(82,650,1116,8);ctx.fillStyle="#f4bd55";ctx.fillRect(82,650,1116*progress,8);
 ctx.fillStyle="rgba(255,255,255,.7)";ctx.font="18px system-ui";ctx.fillText(String(title||"Storyboard preview").slice(0,90),82,695);
}
async function exportWebm(p,status,lang){
 const v=check(p);if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw Error("This browser does not support WebM export. Update Chrome and try again.");
 const c=document.createElement("canvas");c.width=W;c.height=H;const x=c.getContext("2d"),stream=c.captureStream(24);
 const mime=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(t=>MediaRecorder.isTypeSupported(t));if(!mime)throw Error("No supported WebM encoder is available.");
 const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3000000}),chunks=[];
 rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
 const done=new Promise((resolve,reject)=>{rec.onstop=()=>resolve(new Blob(chunks,{type:mime}));rec.onerror=()=>reject(Error("Video encoder failed."));});
 let frame=0;const total=Math.round(v.total*24);rec.start(200);
 try{for(let i=0;i<v.scenes.length;i++){const s=v.scenes[i],count=Math.max(1,Math.round(s.d*24));for(let j=0;j<count;j++){draw(x,s,i,v.scenes.length,(frame+1)/total,p.video_goal||p.title);frame++;if(frame%12===0){status.textContent=(lang==="ar"?"جارٍ التصدير ":"Rendering ")+Math.round(frame/total*100)+"%";await new Promise(r=>setTimeout(r,0));}await new Promise(r=>setTimeout(r,1000/24));}}}catch(e){rec.stop();stream.getTracks().forEach(t=>t.stop());throw e;}
 rec.stop();const blob=await done;stream.getTracks().forEach(t=>t.stop());if(!blob.size)throw Error("The exported video is empty.");
 const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="creatorflow-storyboard-"+Date.now()+".webm";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 status.textContent=(lang==="ar"?"اكتمل التصدير · ":"Export complete · ")+(blob.size/1048576).toFixed(2)+" MB";
}
function attach(container,content,lang,providedPlan){
 const p=providedPlan&&Array.isArray(providedPlan.scenes)?providedPlan:planFrom(content);if(!p||container.querySelector(".cf-video-export"))return;
 try{check(p);}catch{return;}
 const row=document.createElement("div");row.className="cf-video-export";
 const btn=document.createElement("button");btn.type="button";btn.className="btn-ghost";btn.textContent=lang==="ar"?"تصدير معاينة فيديو WebM":"Export WebM video preview";
 const status=document.createElement("span");status.className="cf-video-export-status";status.setAttribute("role","status");
 btn.addEventListener("click",async()=>{btn.disabled=true;try{await exportWebm(p,status,lang);}catch(e){status.textContent=e.message||"Export failed";}finally{btn.disabled=false;}});
 row.append(btn,status);container.appendChild(row);
}
window.CreatorFlowVideoRenderer={attach,validatePlan:check};
})();