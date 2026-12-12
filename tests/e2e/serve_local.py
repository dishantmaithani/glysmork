"""
Run Glysmork's real Django backend on 127.0.0.1:8000 for local testing, with the
external AI services replaced by local stand-ins (no API keys here):
  - Gemini embeddings -> local BAAI/bge-small-en-v1.5 model
  - Groq onboarding analysis -> a fixed, valid analysis (interests come from the form)
  - Groq query parsing -> unavailable, so the engine's backup parser runs
"""
import os, sys, json

REPO = sys.argv[1] if len(sys.argv) > 1 else os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
os.chdir(REPO); sys.path.insert(0, REPO)
os.environ.update({
    'DATABASE_URL': 'sqlite:///' + os.path.join(__import__('tempfile').gettempdir(), 'glysmork_e2e.sqlite3'), 'DEBUG': 'True',
    'SECRET_KEY': 'local-test-only', 'USE_REDIS': 'False',
    'DJANGO_SETTINGS_MODULE': 'chat.settings',
    'MATCH_SIM_LOW': '0.62', 'MATCH_SIM_HIGH': '0.82',  # calibrated for the stand-in model
})

from fastembed import TextEmbedding
_model = TextEmbedding('BAAI/bge-small-en-v1.5')
def _emb(texts):
    return [[float(x) for x in v] for v in _model.embed(list(texts))]

import google.generativeai as genai
def embed_content(model, content, task_type=None, **kw):
    if isinstance(content, list):
        return {'embedding': _emb(content)}
    return {'embedding': _emb([content])[0]}
genai.embed_content = embed_content

import groq_client
def fake_groq(prompt, system=None, temperature=0.7):
    if 'psychological_profile' in prompt:
        return json.dumps({
            "psychological_profile": {"core_traits": ["test"], "attachment_style": "test",
                                      "communication_style": "test", "deep_analysis": "local test"},
            "extracted_interests": [], "extracted_expertise": [],
            "image_prompt_for_persona": "abstract test",
        })
    raise RuntimeError('Groq not available in local test')
groq_client.groq_generate = fake_groq

from django.core.management import execute_from_command_line
execute_from_command_line(['manage.py', 'runserver', '127.0.0.1:8000', '--noreload'])
