"""Ask Gemini for a second opinion. Claude leads: it decides what to ask, and checks every answer before using it.

usage: ask_gemini.py [--model M] [--file PATH ...] "question"      (or the question on stdin)

The key is never kept in a file:
  * saved as a Network secret for generativelanguage.googleapis.com (header x-goog-api-key): the proxy adds it;
  * or the GEMINI_API_KEY environment variable, for one command.
Never send the ELE sheet (customer company names) or other private data without the owner's OK.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

URL = 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent'
# Gemini Helium first (owner, 2026-12-19: "ให้ไปใช้ Gemini ฮีเลียม"; free tier, answered on 2026-12-19), then the
# free flash-lite if it is busy.  The Pro models have no free quota (limit 0).
MODELS = ['gemini-helium', 'gemini-3.5-flash-lite']


def ask(model, text, timeout=120):
    body = json.dumps({'contents': [{'parts': [{'text': text}]}]}).encode()
    req = urllib.request.Request(URL % model, data=body, method='POST', headers={
        'Content-Type': 'application/json',
        'x-goog-api-key': os.environ.get('GEMINI_API_KEY') or 'proxy-injected'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.load(r)
    parts = d['candidates'][0]['content']['parts']
    return ''.join(p.get('text', '') for p in parts if not p.get('thought')), d.get('modelVersion', model)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model')
    ap.add_argument('--file', action='append', default=[])
    ap.add_argument('question', nargs='?')
    a = ap.parse_args()
    text = a.question or sys.stdin.read()
    for f in a.file:
        text += '\n\n--- %s ---\n%s' % (os.path.basename(f), open(f, encoding='utf-8').read())
    errors = []
    for m in ([a.model] if a.model else MODELS):
        try:
            answer, used = ask(m, text)
            print('[%s]\n%s' % (used, answer))
            return 0
        except urllib.error.HTTPError as e:
            msg = e.read().decode('utf-8', 'replace')
            try:
                msg = json.loads(msg)['error']['message']
            except (ValueError, KeyError, TypeError):
                pass
            errors.append('%s: HTTP %s %s' % (m, e.code, msg[:200]))
        except Exception as e:  # timeout, network
            errors.append('%s: %s' % (m, e))
    print('Gemini did not answer:\n' + '\n'.join(errors), file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
