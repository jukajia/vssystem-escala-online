import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jsPDF} from 'jspdf';
import {autoTable} from 'jspdf-autotable';
import ExcelJS from 'exceljs';
test('PDF and Excel dependency smoke test with synthetic content',async()=>{
 const pdf=new jsPDF({orientation:'landscape'});
 autoTable(pdf,{head:[['Colaborador','Dia']],body:[['Pessoa fictícia','01']]});
 const bytes=new Uint8Array(pdf.output('arraybuffer'));assert.equal(new TextDecoder().decode(bytes.slice(0,5)),'%PDF-');assert.ok(bytes.length>1000);
 const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Escala');sheet.addRow(['Pessoa fictícia','TR']);
 const output=await workbook.xlsx.writeBuffer();assert.equal(new Uint8Array(output)[0],0x50);
 const restored=new ExcelJS.Workbook();await restored.xlsx.load(output);assert.equal(restored.getWorksheet('Escala').getCell('B1').value,'TR');
});
