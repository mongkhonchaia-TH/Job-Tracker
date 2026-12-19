"""Ask Gemini for a second opinion. Claude leads: it decides what to ask, and checks every answer before using it.

usage: ask_gemini.py [--chat CHAT.json] [--file PATH ...] "message"      (or the message on stdin)

--chat keeps a discussion: earlier messages and answers are read from CHAT.json and sent again, and this turn is
added to it, so Claude and Gemini can talk a task through over several turns (owner, 2026-12-19: work together,
exchange views, both check; Claude checks last and most closely).  Keep chat files in the scratchpad, not the repo.

The key is never kept in a file:
  * saved as a Network secret for generativelanguage.googleapis.com (header x-goog-api-key): the proxy adds it;
  * or the GEMINI_API_KEY environment variable, for one command.
Never send the ELE sheet (customer company names) or other private data without the owner's OK.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

URL = 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent'
# Always Gemini Helium, thinking level high (owner, 2026-12-19: "ให้ไปใช้ Gemini ฮีเลียมตลอดจำไว้ และระดับความคิดสูง").
# No other model: if Helium is busy, wait and try it again, then report that it did not answer.
MODEL = 'gemini-helium'
THINKING = 'high'
TRIES, WAIT = 3, 20         # seconds before the 2nd try, doubled before the 3rd


def ask(model, contents, timeout=300):
    body = json.dumps({'contents': contents,
                       'generationConfig': {'thinkingConfig': {'thinkingLevel': THINKING}}}).encode()
    req = urllib.request.Request(URL % model, data=body, method='POST', headers={
        'Content-Type': 'application/json',
        'x-goog-api-key': os.environ.get('GEMINI_API_KEY') or 'proxy-injected'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.load(r)
    parts = d['candidates'][0]['content']['parts']
    return ''.join(p.get('text', '') for p in parts if not p.get('thought')), d.get('modelVersion', model)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', action='append', default=[])
    ap.add_argument('--chat')
    ap.add_argument('question', nargs='?')
    a = ap.parse_args()
    text = a.question or sys.stdin.read()
    for f in a.file:
        text += '\n\n--- %s ---\n%s' % (os.path.basename(f), open(f, encoding='utf-8').read())
    history = json.load(open(a.chat, encoding='utf-8')) if a.chat and os.path.exists(a.chat) else []
    contents = history + [{'role': 'user', 'parts': [{'text': text}]}]
    errors = []
    for n in range(TRIES):
        if n:
            time.sleep(WAIT * 2 ** (n - 1))
        m = MODEL
        try:
            answer, used = ask(m, contents)
            print('[%s, thinking %s]\n%s' % (used, THINKING, answer))
            if a.chat:
                contents.append({'role': 'model', 'parts': [{'text': answer}]})
                json.dump(contents, open(a.chat, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
            return 0
        except urllib.error.HTTPError as e:
            msg = e.read().decode('utf-8', 'replace')
            try:
                msg = json.loads(msg)['error']['message']
            except (ValueError, KeyError, TypeError):
                pass
            errors.append('%s: HTTP %s %s' % (m, e.code, msg[:200]))
            if e.code in (400, 401, 403, 404):
                break                    # a wrong key or request: trying again will not help
        except Exception as e:  # timeout, network
            errors.append('%s: %s' % (m, e))
    print('Gemini did not answer:\n' + '\n'.join(errors), file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
