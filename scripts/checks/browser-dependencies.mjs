import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8080/',{waitUntil:'load'});
 const results=await page.evaluate(async()=>{
  const client=window.supabase.createClient('http://127.0.0.1:54321','synthetic-test-key');
  const workbook=window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook,window.XLSX.utils.aoa_to_sheet([['Synthetic',42]]),'Fixture');
  const data=window.XLSX.write(workbook,{bookType:'xlsx',type:'array'});
  const book=window.XLSX.read(data,{type:'array'});
  const exceljs=new window.ExcelJS.Workbook();exceljs.addWorksheet('Fixture').addRow(['Synthetic',42]);
  const bytes=await exceljs.xlsx.writeBuffer();
  const doc=new window.jspdf.jsPDF();doc.text('Synthetic assessment result',10,10);
  return {client:typeof client.from==='function',xlsx:book.Sheets.Fixture.B1.v,excelBytes:bytes.byteLength,pdfBytes:doc.output('arraybuffer').byteLength};
 });
 assert.equal(results.client,true);assert.equal(results.xlsx,42);assert(results.excelBytes>0);assert(results.pdfBytes>0);assert.deepEqual(errors,[]);
 console.log('Pinned browser dependency load, spreadsheet round-trip and PDF smoke passed.');
}finally{await browser.close()}
