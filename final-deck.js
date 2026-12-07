(()=>{
'use strict';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const data=window.DECK_DATA,slides=$$('.slide'),total=data.reduce((n,x)=>n+x.time,0);
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let index=-1;const uploads={},audio=[null,null,null],channelOn=[false,false,false];
const clamp=n=>Math.max(0,Math.min(slides.length-1,n||0));
function resize(){document.documentElement.style.setProperty('--scale',Math.min((innerWidth-22)/1600,(innerHeight-76)/900));}
function writeNotes(){const d=data[index];$('#note-body').innerHTML=`<p class="note-meta">${String(index+1).padStart(2,'0')} / ${data.length}　권장 ${d.time}초<br>전체 권장 ${Math.floor(total/60)}분 ${total%60}초 (상영 포함)</p><h3>${escape(d.title)}</h3><p>${escape(d.note)}</p>${d.prep?`<p class="prep-note">자료 메모<br>${escape(d.prep)}</p>`:''}<h3>근거</h3><ul>${d.sources.map(x=>`<li>${x.startsWith('https://')?`<a href="${escape(x)}" target="_blank" rel="noopener">${escape(x)}</a>`:escape(x)}</li>`).join('')}</ul>`;}
function show(n){const next=clamp(n);if(next!==index){$$('video').forEach(v=>v.pause());audio.forEach(a=>a?.pause());$('#depth-play').innerHTML='동시 재생 <span>▷</span>';$('#stem-play').textContent='연결한 DME 동시 재생';}index=next;slides.forEach((s,i)=>{s.classList.toggle('active',i===index);s.setAttribute('aria-hidden',String(i!==index));});$('#counter').textContent=`${String(index+1).padStart(2,'0')} / ${data.length}`;$('#prev').disabled=index===0;$('#next').disabled=index===slides.length-1;history.replaceState(null,'','#'+(index+1));writeNotes();$$('[data-go]').forEach(b=>b.classList.toggle('current-overview',+b.dataset.go===index));$('#viewport').scrollTop=0;}
$('#prev').onclick=()=>show(index-1);$('#next').onclick=()=>show(index+1);
$('#overview').innerHTML=data.map((d,i)=>`<button data-go="${i}"><span>${String(i+1).padStart(2,'0')}　${escape(d.section)}　${d.time}초</span><b>${escape(d.title)}</b></button>`).join('');
$('#overview-button').onclick=()=>$('#overview').hidden=!$('#overview').hidden;
$$('[data-go]').forEach(b=>b.onclick=()=>{show(+b.dataset.go);$('#overview').hidden=true;});
$('#notes-button').onclick=()=>$('#notes').hidden=!$('#notes').hidden;$('#close-notes').onclick=()=>$('#notes').hidden=true;
async function full(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{}}
$('#full-button').onclick=full;
addEventListener('keydown',e=>{if(e.target.matches('input,textarea,select')||e.ctrlKey||e.metaKey||e.altKey)return;const k=e.key.toLowerCase();if(k==='escape'){$('#notes').hidden=true;$('#overview').hidden=true;return;}if($('dialog[open]'))return;if(['arrowright','pagedown'].includes(k)){e.preventDefault();show(index+1);}if(['arrowleft','pageup'].includes(k)){e.preventDefault();show(index-1);}if(k===' '&&!e.target.closest('button,video')){e.preventDefault();show(index+1);}if(k==='home')show(0);if(k==='end')show(slides.length-1);if(k==='n')$('#notes-button').click();if(k==='o')$('#overview-button').click();if(k==='f')full();});
addEventListener('resize',resize);addEventListener('hashchange',()=>show((Number(location.hash.slice(1))||1)-1));
$('#intro').onclick=()=>{const h=$('.poster-hero');h.classList.remove('revealed','glitch');void h.offsetWidth;h.classList.add('glitch');setTimeout(()=>h.classList.add('revealed'),320);setTimeout(()=>h.classList.remove('glitch'),800);$('#intro').innerHTML='다시 재생 <span>↗</span>';};

// The output and camera stand use exactly the same layer state.
const layers={sky:true,character:true};
let compositeStage='composite';
function renderLayers(){
 const both=layers.sky&&layers.character;if(!both)compositeStage='composite';const upscaled=compositeStage==='upscaled';
 for(const name of ['sky','character']){const value=layers[name]?1:0;$(name==='sky'?'.sky-layer':'.character-layer').style.opacity=value;$(name==='sky'?'.film-sky':'.film-character').style.opacity=value;const b=$(`[data-layer="${name}"]`);b.classList.toggle('selected',layers[name]);b.setAttribute('aria-pressed',String(layers[name]));}
 $('.upscaled-layer').style.opacity=upscaled?1:0;$('.upscaled-layer').setAttribute('aria-hidden',String(!upscaled));
 $('#layer-readout').textContent=upscaled?'업스케일링 결과':both?'공통 배경 + 캐릭터':layers.sky?'공통 배경':layers.character?'캐릭터 원화':'레이어 없음';
 $('#composite-result-label').textContent=upscaled?'업스케일링 결과':'완성 레퍼런스';
 $('#composite-upscale').disabled=!both;$('#composite-upscale').classList.toggle('selected',upscaled);$('#composite-upscale').setAttribute('aria-pressed',String(upscaled));
 $('#composite-stage').classList.toggle('selected',!upscaled);$('#composite-stage').setAttribute('aria-pressed',String(!upscaled));
 $('#upscale-hint').textContent=both?'클릭해서 업스케일링 결과 확인':'배경과 캐릭터를 모두 켜면 전환';
 $$('[data-preview]').forEach(b=>{const state=b.dataset.preview;const on=state==='upscaled'?upscaled:!upscaled&&(state==='both'?both:state==='sky'?layers.sky&&!layers.character:!layers.sky&&layers.character);b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));if(state==='upscaled')b.disabled=!both;});
}
$$('[data-layer]').forEach(b=>b.onclick=()=>{layers[b.dataset.layer]=!layers[b.dataset.layer];renderLayers();});
$$('[data-preview]').forEach(b=>b.onclick=()=>{const state=b.dataset.preview;if(state==='upscaled'){if(!(layers.sky&&layers.character))return;compositeStage='upscaled';}else{compositeStage='composite';layers.sky=state!=='character';layers.character=state!=='sky';}renderLayers();});
$('#composite-upscale').onclick=()=>{if(!(layers.sky&&layers.character))return;compositeStage='upscaled';renderLayers();};
$('#composite-stage').onclick=()=>{compositeStage='composite';renderLayers();};

const stepText=['원본 영상이나 뎁스맵을 읽고, 무엇이 일어나는지 먼저 설명','보고한 장면을 원본과 대조하고, 잘못 이해한 부분을 수정','컷 사이의 움직임을 초 단위로 지정한 뒤 영어 프롬프트로 정리'];
$$('[data-step]').forEach(b=>b.onclick=()=>{$$('[data-step]').forEach(x=>x.classList.toggle('selected',x===b));$('#step-detail').textContent=stepText[+b.dataset.step];});
$('#timeline').oninput=e=>{const t=+e.target.value;$('#time-number').textContent=t.toFixed(3);$('#timeline-playhead').style.left=(t/4*100)+'%';$('#timeline-state').textContent=t<3.367?'장면의 움직임 재현':'마지막 화면 유지';};
$('#depth-reveal').oninput=e=>$('#depth-wipe').style.clipPath=`inset(0 0 0 ${100-e.target.value}%)`;

const source=$('#depth-source'),depth=$('#depth-output');let pairBusy=false;
function setDepthRange(){const max=Math.min(source.duration||Infinity,depth.duration||Infinity);if(Number.isFinite(max))$('#depth-time').max=Math.max(0,max-.015);}
source.onloadedmetadata=depth.onloadedmetadata=setDepthRange;
$('#depth-play').onclick=async()=>{if(pairBusy)return;if(!source.paused){source.pause();depth.pause();$('#depth-play').innerHTML='동시 재생 <span>▷</span>';return;}pairBusy=true;try{if(source.ended||source.currentTime>=source.duration-.05)source.currentTime=0;depth.currentTime=source.currentTime;await Promise.all([source.play(),depth.play()]);$('#depth-play').innerHTML='일시 정지 <span>Ⅱ</span>';}catch{source.pause();depth.pause();$('#depth-play').textContent='다시 재생';}finally{pairBusy=false;}};
$('#depth-time').oninput=e=>{const t=+e.target.value;source.currentTime=t;depth.currentTime=t;$('#depth-readout').textContent=t.toFixed(2)+'초';};
source.ontimeupdate=()=>{$('#depth-time').value=source.currentTime;$('#depth-readout').textContent=source.currentTime.toFixed(2)+'초';if(!depth.paused&&Math.abs(source.currentTime-depth.currentTime)>.12)depth.currentTime=source.currentTime;};
source.onended=()=>{depth.pause();$('#depth-play').innerHTML='다시 재생 <span>▷</span>';};

const dialog=$('#review-dialog');let focusBefore=null;
function openReview(html){focusBefore=document.activeElement;$('#review-content').innerHTML=html;dialog.showModal();$('#close-dialog').focus();}
function closeReview(){dialog.querySelectorAll('video').forEach(v=>v.pause());dialog.close();focusBefore?.focus();}
$('#close-dialog').onclick=closeReview;dialog.addEventListener('close',()=>dialog.querySelectorAll('video').forEach(v=>v.pause()));dialog.onclick=e=>{if(e.target===dialog)closeReview();};
$$('[data-review="quality"]').forEach(b=>b.onclick=()=>{if(uploads.before&&uploads.after)openReview(`<h2>SeedVR2 처리 전후</h2><div class="comparison-images"><figure><img src="${uploads.before}" alt="처리 전"><figcaption>처리 전</figcaption></figure><figure><img src="${uploads.after}" alt="처리 후"><figcaption>처리 후</figcaption></figure></div>`);else openReview('<h2>기준 이미지</h2><img src="assets/reference10.png" alt="#10 기준 이미지">');});
$$('[data-sheet]').forEach(b=>b.onclick=()=>{const who=b.dataset.sheet;openReview(who==='daisuke'?'<h2>최산해 캐릭터 시트</h2><img src="assets/daisuke-sheet.png" alt="최산해 캐릭터 시트">':'<h2>서정우 캐릭터 디자인 시트</h2><img src="assets/ken-sheet.png" alt="서정우 캐릭터 디자인 시트">');});
$('#depth-code').onclick=()=>openReview(`<h2>장면에 맞춘 뎁스맵 처리</h2><div class="upscale-explainer"><div><span>01 / ESTIMATE</span><b>깊이 추정</b><p>Depth Anything V2로 프레임별 상대 깊이를 추정</p></div><div><span>02 / STABILIZE</span><b>밝기 범위 안정화</b><p>시간에 따른 명암 범위 변화를 완화하는 코드</p></div><div><span>03 / ADJUST</span><b>형상 보정 기능</b><p>발광 효과 처리와 장면별 명암 보정을 위한 선택 기능</p></div></div><p>실제 실행 옵션은 남은 기록만으로 확정할 수 없다. 화면에는 원본과 확보된 Claude 결과를 제시했다.</p><a class="source-link" href="assets/depth-code.py" download>사용자가 제공한 제작 코드 다운로드</a>${uploads.ae?`<h2 style="margin-top:30px">AE 결과 비교</h2><video src="${uploads.ae}" controls playsinline></video>`:''}`);
$('#upscale-info').onclick=()=>openReview('<h2>업스케일링은 무엇을 하는가?</h2><div class="upscale-explainer"><div><span>01 / INPUT</span><b>저해상도 영상 분석</b><p>입력에 남아 있는 윤곽과 질감, 노이즈를 분석한다</p></div><div><span>02 / ESTIMATION</span><b>세부 표현 추정</b><p>학습한 패턴을 바탕으로 보완한다. 모델에 따라 주변 프레임도 활용한다</p></div><div><span>03 / OUTPUT</span><b>더 큰 영상으로 출력</b><p>입력에서 사라진 작은 형태는 원하는 모습과 다르게 보완될 수 있다</p></div></div><p>이번 프로젝트에서는 재생성한 1080p의 선화와 디테일이 더 만족스러웠다. 업스케일링은 크레딧 절약에 유리한 대안으로 판단했다.</p><a class="source-link" href="https://docs.topazlabs.com/video-ai/filters/enhancement" target="_blank" rel="noopener">Topaz 공식 Enhancement 설명</a>');
$('#previs-open').onclick=()=>openReview('<h2>Blender 프리비즈 실험</h2><video src="assets/previs.mp4" controls muted playsinline preload="metadata"></video><p>동선을 전달하기 위해 시도했지만, 이번 작업에서는 기대한 만큼 효과를 얻지 못해 주된 제작 방식으로 삼지 않았다.</p>');
$('#red-material-toggle').onclick=()=>{const b=$('#red-material-toggle'),hospital=b.classList.toggle('hospital-front');$('#red-material-name').textContent=(hospital?'병원 모니터':'도시 전광판')+' · 클릭해서 앞뒤 전환';b.setAttribute('aria-label',hospital?'도시 전광판 소재를 앞으로 가져오기':'병원 모니터 소재를 앞으로 가져오기');};

function renderChannels(){$$('[data-channel]').forEach(b=>{const c=+b.dataset.channel;b.classList.toggle('on',channelOn[c]);b.setAttribute('aria-pressed',String(channelOn[c]));$$(`.meter-${c},.mute-${c}`).forEach(x=>x.classList.toggle('is-muted',!channelOn[c]));$$(`.fader-${c}`).forEach(x=>x.classList.toggle('fader-off',!channelOn[c]));if(audio[c])audio[c].muted=!channelOn[c];});$('#channel-readout').textContent=['D','M','E'].filter((_,i)=>channelOn[i]).join(' + ')||'MUTE';}
$$('[data-channel]').forEach(b=>b.onclick=()=>{const c=+b.dataset.channel;channelOn[c]=!channelOn[c];renderChannels();});
$$('[data-upload]').forEach(input=>input.onchange=()=>{const file=input.files[0];if(!file)return;const key=input.dataset.upload;if(uploads[key])URL.revokeObjectURL(uploads[key]);uploads[key]=URL.createObjectURL(file);$('#asset-status').textContent=`자료 연결: ${file.name}`;if(uploads.before&&uploads.after)$('.quality-link').textContent='SeedVR2 처리 전후 비교 ↗';});
$$('[data-audio]').forEach(input=>input.onchange=()=>{const file=input.files[0];if(!file)return;const c=+input.dataset.audio;if(audio[c]){audio[c].pause();URL.revokeObjectURL(audio[c].src);}audio[c]=new Audio(URL.createObjectURL(file));audio[c].muted=!channelOn[c];$('#asset-status').textContent=`음원 연결: ${file.name}`;});
$('#stem-play').onclick=async()=>{const loaded=audio.filter(Boolean);if(!loaded.length){$('#asset-status').textContent='DME 음원을 먼저 연결해 주세요.';return;}if(loaded.some(a=>!a.paused)){loaded.forEach(a=>a.pause());$('#stem-play').textContent='연결한 DME 동시 재생';return;}loaded.forEach(a=>a.currentTime=0);const results=await Promise.allSettled(loaded.map(a=>a.play()));$('#stem-play').textContent=results.some(r=>r.status==='fulfilled')?'DME 일시 정지':'다시 재생';};
$$('.compare-scene').forEach(b=>b.onclick=()=>{const n=b.dataset.scene;$$('.compare-scene').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));$$('.compare-frame img').forEach(img=>img.classList.toggle('active',img.dataset.scene===n));});
window.deck={show,get index(){return index;},get compositeStage(){return compositeStage;},data,layers};
renderChannels();resize();show((Number(location.hash.slice(1))||1)-1);renderLayers();
})();
