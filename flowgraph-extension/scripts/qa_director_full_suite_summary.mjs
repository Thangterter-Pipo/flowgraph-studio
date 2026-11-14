import{readFileSync}from'node:fs';
const p='evidence/DIRECTOR_MEDIA_FULL_REGRESSION_20261113.json',r=JSON.parse(readFileSync(p,'utf8'));
const failed=[];
for(const suite of r.testResults||[])for(const t of suite.assertionResults||[])if(t.status!=='passed')failed.push({file:suite.name.split(/[\\/]/).slice(-2).join('/'),title:t.fullName,status:t.status});
console.log(JSON.stringify({file:p,total:r.numTotalTests,passed:r.numPassedTests,failed:r.numFailedTests,skipped:r.numPendingTests,files:r.numTotalTestSuites,failedSuites:r.numFailedTestSuites,failedList:failed},null,2));