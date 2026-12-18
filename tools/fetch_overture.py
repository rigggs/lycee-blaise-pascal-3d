import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, json, sys
theme=sys.argv[1]
s3=fs.S3FileSystem(anonymous=True,region='us-west-2')
d=ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/{theme}',filesystem=s3,format='parquet')
x0,x1,y0,y1=7.3398,7.3468,48.0820,48.0855
f=(pc.field('bbox','xmin')<x1)&(pc.field('bbox','xmax')>x0)&(pc.field('bbox','ymin')<y1)&(pc.field('bbox','ymax')>y0)
cols=[c for c in ['id','geometry','height','num_floors','class','subtype','names','roof_shape','facade_color','roof_color','facade_material','roof_material','min_height','level','sources'] if c in d.schema.names]
t=d.to_table(filter=f,columns=cols)
print(theme,t.num_rows)
import pyarrow.parquet
pyarrow.parquet.write_table(t,theme.replace('/','_').replace('=','-')+'.parquet')
