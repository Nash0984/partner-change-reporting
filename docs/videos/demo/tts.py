# Speaks each line of one video with the free local Kokoro voice and records how long each line lasts.
import sys,json,os,wave,numpy as np
from kokoro_onnx import Kokoro
S=os.environ['WORK_DIR'];K=os.environ['KOKORO_DIR'];n=sys.argv[1]
k=Kokoro(K+'/models/kokoro-v1.0.onnx',K+'/models/voices-v1.0.bin')
d=[]
for i,t in enumerate(json.load(open(f'{S}/work/{n}.json'))):
    a,sr=k.create(t.replace('JAWN','Jawn'),voice='af_heart',speed=1.0,lang='en-us')
    with wave.open(f'{S}/audio/{n}-{i}.wav','wb') as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(sr);w.writeframes((np.clip(a,-1,1)*32767).astype('<i2').tobytes())
    d.append(len(a)/sr)
json.dump(d,open(f'{S}/work/{n}.dur.json','w'))
