import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quoteBand,quoteLane,quoteDisplayStatus} from '../lib/quote-mac.ts';
test('MAC categories respect monetary boundaries and minimum of 300',()=>{
 for(const [value,band] of [[299.99,'Sem faixa definida'],[300,'Bronze'],[599.99,'Bronze'],[600,'Prata'],[899.99,'Prata'],[900,'Ouro'],[1299.99,'Ouro'],[1300,'Diamante'],[NaN,'Sem faixa definida']])assert.equal(quoteBand(value),band);
});
test('pending records stay awaiting recovery without inventing a successful contact',()=>{
 assert.equal(quoteLane('pending'),'active');assert.equal(quoteLane('no_response'),'not_recovered');assert.equal(quoteLane('contacted'),'in_progress');
 assert.equal(quoteLane('partially_recovered'),'in_progress');assert.equal(quoteLane('partial_closed'),'recovered');assert.equal(quoteLane('recovered'),'recovered');assert.equal(quoteLane('not_recovered'),'not_recovered');
});

test("active assignments have a separate lane without overriding recovery",()=>{assert.equal(quoteLane("pending",true),"in_progress");assert.equal(quoteLane("no_response",true),"not_recovered");assert.equal(quoteLane("partially_recovered",true),"in_progress");assert.equal(quoteLane("not_recovered",true),"not_recovered")});

test("stored outcomes map to four visible statuses",()=>{for(const [old,current] of [["no_response","not_recovered"],["partial_closed","recovered"],["partially_recovered","contacted"],["recovered","recovered"]])assert.equal(quoteDisplayStatus(old),current)});
