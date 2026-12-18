"""Read an ELE Summary workbook (xlsx converted from xls) into one dict per booth row."""
import openpyxl, json, sys
G={'Standard':'STD','Socket':'SOC','Additional Order for Lighting':'LIGHT','Breaker For Power':'PWR','Breaker for Lighting':'LIG',
   'Spacial Fitting':'FIT','Compressor Air':'AIR','Water':'WATER','Audio/Visual Equip':'AV','ก่อสร้าง/รื้อถอน':'SET','Total':'TOT'}
def read(path):
    wb=openpyxl.load_workbook(path,data_only=True); out=[]
    for ws in wb:
        hdr={};grp={};g=''
        for c in range(1,73):
            v=ws.cell(3,c).value
            if isinstance(v,str) and v.strip(): g=G.get(v.strip(),v.strip())
            grp[c]=g
            hdr[c]=' '.join(str(ws.cell(r,c).value).strip() for r in range(4,7) if ws.cell(r,c).value not in (None,''))
            if hdr[c] in ('SUR CHA RGE','CON NET ION'): grp[c]={'SUR CHA RGE':'CE','CON NET ION':'CN'}[hdr[c]]
        sizec=[c for c in range(3,8) if 'SQ' in hdr[c]]
        statc=sizec[-1]+1; compc=statc+1
        tot=[r for r in range(8,ws.max_row+1) if ws['B%d'%r].value=='Total Add Order'][0]
        tail={ws.cell(7,c).value.strip():c for c in range(60,73) if isinstance(ws.cell(7,c).value,str)}
        zone=''
        for r in range(8,tot):
            b=ws['B%d'%r].value
            vals={c:ws.cell(r,c).value for c in range(1,73) if ws.cell(r,c).value not in (None,'')}
            if not b: continue
            b=str(b).strip()
            items=[(grp[c],hdr[c],vals[c]) for c in range(compc+1,tail['Date']) if c in vals]
            if not items and len([c for c in vals if c>2])==0: zone=b; continue
            out.append({'sheet':ws.title,'row':r,'zone':zone,'booth':b,'size':[hdr[c].split()[0] for c in sizec if vals.get(c)],
                'status':vals.get(statc),'company':str(vals.get(compc,'')).strip(),'items':items,
                'date':vals.get(tail['Date']),'qtyday':vals.get(tail['QTY / Day']),
                'util':vals.get(tail['Utility Service']),'pit':vals.get(c) if (c:=tail.get('Pit') or tail.get('Plan')) else None})
    return out
if __name__=='__main__':
    d=read(sys.argv[1]); json.dump(d,open(sys.argv[2],'w'),ensure_ascii=False,indent=0,default=str); print(len(d))
