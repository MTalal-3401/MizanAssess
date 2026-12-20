/* Grouped, responsive teacher navigation shell. */
(function(){
'use strict';
if(typeof renderShell!=='function')return;
const baseShell=renderShell;
const groups=[
 {label:'Students',icon:'♙',routes:[['students','Student Management'],['requests','Enrolment Requests']]},
 {label:'Question Bank',icon:'▦',routes:[['subjects','Subjects'],['question-bank','Question Bank']]},
 {label:'Assessments',icon:'☑',routes:[['assessments','Assessments'],['reports','Reports']]}
];
const routeIcon={students:'♙',requests:'✉',subjects:'▦','question-bank':'▤',assessments:'☑',reports:'▥','teacher-profile':'●'};
function activeGroup(g){return g.routes.some(([r])=>state.route===r)}
function groupMarkup(g,i){
 return '<div class="mt-group '+(activeGroup(g)?'active':'')+'"><button class="mt-group-trigger" type="button" onclick="teacherNavToggle(event,\''+i+'\')" aria-expanded="false"><span>'+g.icon+'</span><span>'+g.label+'</span><span class="mt-chevron">⌄</span></button>'+
 '<div class="mt-group-menu">'+g.routes.map(([r,l])=>'<button type="button" class="'+(state.route===r?'active':'')+'" onclick="teacherNavGo(\''+r+'\')"><span>'+routeIcon[r]+'</span><span>'+l+'</span></button>').join('')+'</div></div>';
}
window.teacherNavCloseAll=()=>document.querySelectorAll('.mt-group.open,.mt-profile-wrap.open').forEach(x=>x.classList.remove('open'));
window.teacherNavToggle=(e,key)=>{e?.stopPropagation();const el=e.currentTarget.closest('.mt-group');const was=el.classList.contains('open');teacherNavCloseAll();if(!was)el.classList.add('open')};
window.teacherProfileToggle=e=>{e?.stopPropagation();const el=e.currentTarget.closest('.mt-profile-wrap');const was=el.classList.contains('open');teacherNavCloseAll();if(!was)el.classList.add('open')};
window.teacherNavGo=route=>{teacherNavCloseAll();nav(route)};
window.teacherLogout=()=>{teacherNavCloseAll();logout()};
document.addEventListener('click',e=>{if(!e.target.closest('.mt-group,.mt-profile-wrap'))teacherNavCloseAll()});
renderShell=function(){
 if(state.user?.role==='student')return baseShell();
 const identity=state.user?.name||data.teacherAccount?.name||'Teacher',ini=typeof initials==='function'?initials(identity):'MA';
 const mobile=[['home','Overview'],['students','Students'],['subjects','Subjects'],['assessments','Assessments']];
 return '<div class="shell mt-teacher-shell"><header class="topbar mt-topbar"><div class="topbar-inner mt-topbar-inner">'+
 '<button class="mt-brand" onclick="teacherNavGo(\'home\')" aria-label="Overview"><span class="brand-mark">M</span><span><strong>MizanAssess</strong><small>'+h(identity)+'</small></span></button>'+
 '<nav class="mt-group-nav" aria-label="Teacher navigation">'+groups.map(groupMarkup).join('')+'</nav>'+
 '<div class="mt-profile-wrap"><button class="mt-profile" type="button" onclick="teacherProfileToggle(event)" aria-label="Open account menu"><span class="mt-avatar">'+h(ini)+'</span><span><strong>'+h(identity)+'</strong><small>Examiner</small></span><span class="mt-chevron">⌄</span></button>'+
 '<div class="mt-profile-menu"><button type="button" onclick="teacherNavGo(\'teacher-profile\')"><span>●</span><span><strong>My Profile</strong><small>Account & preferences</small></span></button><div class="mt-menu-rule"></div><button type="button" class="danger" onclick="teacherLogout()"><span>↪</span><span><strong>Log out</strong><small>Sign out of MizanAssess</small></span></button></div></div>'+
 '</div></header><main class="main mt-main">'+renderRoute()+'</main><nav class="mobile-nav">'+mobile.map(([r,l])=>'<button class="'+(state.route===r?'active':'')+'" onclick="teacherNavGo(\''+r+'\')"><span class="mt-nav-icon">'+(routeIcon[r]||'⌂')+'</span><span>'+h(l)+'</span></button>').join('')+'</nav>'+renderModal()+renderPrintPaper()+'</div>';
};
})();