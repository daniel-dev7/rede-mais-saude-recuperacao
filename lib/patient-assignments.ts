export type PatientAssignment={
 unit_id:string;
 identity_key:string;
 patient_id:string|null;
 source_key:"missed"|"cancelled"|"quote";
 record_key:string;
 operator_id:string;
 operator_name:string|null;
};

export function patientAssignmentFor(assignments:PatientAssignment[],unitId:string,source:PatientAssignment["source_key"],recordId:string,patientId:string|null){
 return assignments.find(assignment=>assignment.unit_id===unitId&&(patientId?assignment.patient_id===patientId:assignment.patient_id===null&&assignment.source_key===source&&assignment.record_key===recordId))??null;
}
