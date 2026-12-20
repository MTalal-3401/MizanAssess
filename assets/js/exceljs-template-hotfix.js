/* Hotfix for ExcelJS definedNames.add argument order used by the LLM template builder. */
(function(){
  'use strict';
  if(!window.ExcelJS?.Workbook) return;
  try{
    const probe = new window.ExcelJS.Workbook();
    const manager = probe.definedNames;
    if(!manager || typeof manager.add !== 'function') return;
    const proto = Object.getPrototypeOf(manager);
    if(!proto || proto.__mamDefinedNameHotfix) return;
    const originalAdd = proto.add;
    proto.add = function(locStr, name){
      const first = String(locStr ?? '');
      const second = String(name ?? '');
      const firstLooksLikeName = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(first);
      const secondLooksLikeAddress = /!\$?[A-Z]+\$?\d+/.test(second);
      if(firstLooksLikeName && secondLooksLikeAddress){
        return originalAdd.call(this, second, first);
      }
      return originalAdd.call(this, locStr, name);
    };
    Object.defineProperty(proto,'__mamDefinedNameHotfix',{value:true});
  }catch(_){
    // If ExcelJS internals change, fail open; the normal template builder will report its own error.
  }
})();
