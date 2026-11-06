import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import docfill as F
T=os.path.join(os.environ['TEMP'],'tpl','Template_Giu_Nguyen_Style_Goc')
spec={'template':'09_Test_Plan_Goc.docx','replace':{'[Project title]':'FlowGraph Extension'},
 'sections':[{'h':'1. Introduction','items':[('p','Hello **bold** world'),('b','bullet one'),('h','Label:'),('b','bullet two')]},
             {'h':'7. Test Environment','items':[('table',[['A','B'],['C','D']])]}]}
out=os.path.join(os.environ['TEMP'],'tpl','smoke.docx')
print(F.build(spec,T,out))
import docx; d=docx.Document(out)
for p in d.paragraphs[38:50]: print(repr(p.style.name), p.text[:60])
