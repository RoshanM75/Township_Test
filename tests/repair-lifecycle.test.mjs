import test from 'node:test';
import assert from 'node:assert/strict';
import {conditionMatches,observedJourneyChange,physicalRepair,repairField} from '../lib/repair-evidence.ts';
import {photoEvidenceProblem} from '../lib/verification-fields.ts';
import {reportStatus} from '../lib/report-status.ts';

test('work completion remains an active field check; information and duplicates are separate',()=>{
    assert.equal(reportStatus({checked_at:'2026-12-01',work_completed_at:'2026-12-02'}),'Awaiting reinspection');
    assert.equal(reportStatus({status:'fixed',duplicate_of:'15'}),'Linked to another case');
    assert.equal(physicalRepair('check_requested'),false);
    assert.equal(physicalRepair('no_ramp'),true);
    assert.equal(repairField({kind:'blocked',asset_id:'14'}),'available');
    assert.equal(repairField({kind:'blocked'}),'path_open');
    assert.equal(conditionMatches('surface_rating',2,true),false);
    assert.equal(conditionMatches('surface_rating',1,true),true);
    assert.equal(conditionMatches('shade_observed',0,true),false);
    assert.equal(conditionMatches('has_kerb_ramp',undefined,false),false);
});
test('witnessed changes require matching origin, destination, profile and time, including loss and unchanged results',()=>{
    const base={phase:'before',origin_id:'1',destination_id:'2',profile:'wheelchair',budget_min:10,outcome:'blocked'};
    const success={...base,phase:'after',outcome:'reached'};
    for(const change of [{origin_id:'3'},{destination_id:'4'},{profile:'everyday'},{budget_min:20}]){
        const result=observedJourneyChange([base,{...success,...change}]);
        assert.equal(result.matched,0); assert.equal(result.unpaired,2);
    }
    const result=observedJourneyChange([base,success,{...base,origin_id:'3',outcome:'reached'},{...success,origin_id:'3',outcome:'blocked'},
        {...base,origin_id:'4'},{...success,origin_id:'4',outcome:'blocked'}]);
    assert.equal(result.matched,3);assert.equal(result.gained.length,1);assert.equal(result.lost.length,1);assert.equal(result.unpaired,0);
});

test('ordinary photographs can support visible observations and cannot supply measurements or verify operation',()=>{
    for(const status of ['reported','verified']){
        for(const field of ['clear_width_m','slope_pct','ped_green_s'])assert.ok(photoEvidenceProblem('photo_review',status,[field]));
    }
    for(const field of ['lift_available','path_open','step_free','audible_signal']){
        assert.ok(photoEvidenceProblem('photo_review','verified',[field]));assert.equal(photoEvidenceProblem('photo_review','reported',[field]),null);
    }
    assert.equal(photoEvidenceProblem('photo_review','verified',['has_steps']),null);
    assert.equal(photoEvidenceProblem('site_visit','verified',['slope_pct']),null);
});
