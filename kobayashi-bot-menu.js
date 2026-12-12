/* 案内ボット(FAQ版・AI回答版)共通のヘッダーメニュー
   使い方:<script src="kobayashi-bot-menu.js" data-switch-label="…" data-switch-href="…"></script>
   「最初の画面に戻る」は、各ページが用意する window.resetBotChat() を呼ぶ */
{
const me=document.currentScript;
const wrap=document.querySelector('header .wrap');
const NEWTAB='<span class="bm-sr">(別のタブで開きます)</span>';
const escA=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

wrap.classList.add('bm-has');
wrap.insertAdjacentHTML('beforeend',
  '<button class="bm-btn" type="button" aria-label="メニューを開く" aria-expanded="false" aria-controls="bm-menu">'+
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>'+
  '<nav class="bm-menu" id="bm-menu" aria-label="サイトメニュー" hidden>'+
    '<button class="bm-item" type="button" data-act="reset">最初の画面に戻る</button>'+
    '<a class="bm-item" href="'+escA(me.dataset.switchHref)+'">'+escA(me.dataset.switchLabel)+'</a>'+
    '<a class="bm-item" href="https://support-navi-kobayashi.vercel.app/#kayoi" target="_blank" rel="noopener">サポートナビ小林市'+NEWTAB+'</a>'+
    '<hr class="bm-sep">'+
    '<a class="bm-item bm-about" href="https://sonosann-webai.net/" target="_blank" rel="noopener">このサイトについて(運営:sonosann Web&amp;AIサポート)'+NEWTAB+'</a>'+
  '</nav>');

const btn=wrap.querySelector('.bm-btn');
const menu=wrap.querySelector('.bm-menu');
function setOpen(open){
  menu.hidden=!open;
  btn.setAttribute('aria-expanded',open?'true':'false');
  btn.setAttribute('aria-label',open?'メニューを閉じる':'メニューを開く');
}
btn.addEventListener('click',()=>setOpen(menu.hidden));
menu.addEventListener('click',ev=>{
  const it=ev.target.closest('.bm-item');if(!it)return;
  setOpen(false);
  if(it.dataset.act==='reset'){
    if(typeof window.resetBotChat==='function')window.resetBotChat();
    window.scrollTo({top:0,behavior:'smooth'});
  }
});
document.addEventListener('click',ev=>{
  if(!menu.hidden&&!menu.contains(ev.target)&&!btn.contains(ev.target))setOpen(false);
});
document.addEventListener('keydown',ev=>{
  if(ev.key==='Escape'&&!menu.hidden){setOpen(false);btn.focus()}
});
}
