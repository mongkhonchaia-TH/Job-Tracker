"""Speak one or more lines of script.json again (Gemini speech, voice Sulafat) -> <folder>/<lesson>-<act>.mp3

    python3 voice.py <folder> 3/used 1/android

Sends only the spoken line. The owner allowed this speech model for the guide's voice only; the key is added by the
proxy (network secret), so none is needed here.
"""
import base64, io, json, os, subprocess, sys, urllib.request, wave
here, out, ids = os.path.dirname(os.path.abspath(__file__)), sys.argv[1], sys.argv[2:]
say = {f"{p['id']}/{b['act']}": b['say'] for p in json.load(open(os.path.join(here, 'script.json'))) for b in p['beats']}
for i in ids:
    body = {'contents': [{'role': 'user', 'parts': [{'text': say[i]}]}], 'generationConfig': {'responseModalities': ['AUDIO'],
            'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': 'Sulafat'}}}}}
    req = urllib.request.Request('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent',
                                 data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=200) as h: j = json.load(h)
    pcm = b''.join(base64.b64decode(q['inlineData']['data']) for q in j['candidates'][0]['content']['parts'] if 'inlineData' in q)
    if pcm[:4] == b'RIFF':  # a WAV file: only its sound, not the notes stored after it (they play as a loud click)
        with wave.open(io.BytesIO(pcm)) as w: pcm = w.readframes(w.getnframes())
    f = os.path.join(out, i.replace('/', '-') + '.mp3')
    trim = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '-', '-af', trim, '-b:a', '64k', f], input=pcm, check=True)
    print(f, round(len(pcm) / 48000, 1), 's')
