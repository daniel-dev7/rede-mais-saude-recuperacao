import {test} from 'node:test';
import assert from 'node:assert/strict';
import {missedImportWindow,isWithinMissedImportWindow} from '../lib/import-window.ts';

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
