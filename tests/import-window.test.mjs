import {test} from 'node:test';
import assert from 'node:assert/strict';
import {missedImportWindow,isWithinMissedImportWindow,defaultAppointmentRange} from '../lib/import-window.ts';

test('allows exactly the ten previous calendar days, excluding today and future dates',()=>{
 const now=new Date('2026-10-13T15:00:00Z');
 assert.deepEqual(missedImportWindow(now),{startDate:'2026-10-03',endDate:'2026-10-12'});
 for(const date of ['2026-10-03','2026-10-12'])assert.equal(isWithinMissedImportWindow(date,now),true);
 for(const date of ['2026-10-02','2026-10-13','2026-10-14'])assert.equal(isWithinMissedImportWindow(date,now),false);
});

test('uses local midnight and handles month and year boundaries',()=>{
 assert.deepEqual(missedImportWindow(new Date('2026-01-01T02:59:59Z')),{startDate:'2025-12-21',endDate:'2025-12-30'});
 assert.deepEqual(missedImportWindow(new Date('2026-01-01T03:00:00Z')),{startDate:'2025-12-22',endDate:'2025-12-31'});
});

test('Faltosos carrega os 10 dias anteriores por padrão; as outras abas mantêm apenas ontem',()=>{
 const now=new Date('2026-11-09T15:00:00Z');
 // Valida que o período padrão de Faltosos é D-10 até D-1 (hoje fica de fora).
 assert.deepEqual(defaultAppointmentRange('Faltosos',now),{from:'2026-10-30',to:'2026-11-08'});
 // Valida que Pacientes e Financeiro continuam com o padrão antigo (somente ontem).
 for(const tab of ['Pacientes','Financeiro'])assert.deepEqual(defaultAppointmentRange(tab,now),{from:'2026-11-08',to:'2026-11-08'});
});

test('o período padrão acompanha o fuso das clínicas na virada do dia',()=>{
 // Valida que às 02:59Z (23:59 em Belém) o "hoje" ainda é o dia anterior.
 assert.deepEqual(defaultAppointmentRange('Faltosos',new Date('2026-01-01T02:59:59Z')),{from:'2025-12-21',to:'2025-12-30'});
 // Valida que às 03:00Z (00:00 em Belém) a janela avança um dia.
 assert.deepEqual(defaultAppointmentRange('Faltosos',new Date('2026-01-01T03:00:00Z')),{from:'2025-12-22',to:'2025-12-31'});
});
