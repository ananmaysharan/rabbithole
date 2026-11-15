"""Generate a credential-free Shortcut template. Sign it with Apple's shortcuts CLI."""
from pathlib import Path
import plistlib
import uuid
import json
import sys

root = Path(__file__).resolve().parent.parent
ids = {name: str(uuid.uuid4()).upper() for name in ['key', 'url', 'input', 'request', 'message']}
def ref(name, label):
    return {'OutputUUID': ids[name], 'Type': 'ActionOutput', 'OutputName': label}
def token(name, label):
    return {'Value': ref(name, label), 'WFSerializationType': 'WFTextTokenAttachment'}
def text(value, attachments=None):
    return {'Value': {'string': value, 'attachmentsByRange': attachments or {}}, 'WFSerializationType': 'WFTextTokenString'}
def dictionary(items):
    return {'Value': {'WFDictionaryFieldValueItems': [{'WFItemType': 0, 'WFKey': text(k), 'WFValue': v} for k, v in items]}, 'WFSerializationType': 'WFDictionaryFieldValue'}
def action(identifier, params):
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + identifier, 'WFWorkflowActionParameters': params}
workflow = {
    'WFWorkflowName': 'Add a thought',
    'WFWorkflowClientVersion': '4018.0.4',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': 4278190335, 'WFWorkflowIconGlyphNumber': 59511},
    'WFWorkflowInputContentItemClasses': [],
    'WFWorkflowOutputContentItemClasses': [],
    'WFWorkflowHasOutputFallback': False,
    'WFWorkflowHasShortcutInputVariables': False,
    'WFWorkflowTypes': [],
    'WFQuickActionSurfaces': [],
    'WFWorkflowImportQuestions': [
        {'ActionIndex': 0, 'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'Text': 'Paste your capture key.', 'DefaultValue': ''},
        {'ActionIndex': 1, 'Category': 'Parameter', 'ParameterKey': 'WFURLActionURL', 'Text': 'Paste your API address ending in /api/thoughts.', 'DefaultValue': 'https://your-domain.example/api/thoughts'},
    ],
    'WFWorkflowActions': [
        action('gettext', {'UUID': ids['key'], 'WFTextActionText': 'PASTE_YOUR_KEY'}),
        action('url', {'UUID': ids['url'], 'WFURLActionURL': 'https://your-domain.example/api/thoughts'}),
        action('ask', {
            'UUID': ids['input'], 'WFInputType': 'Text',
            'WFAskActionPrompt': 'What’s the text?',
            'WFAllowsMultilineText': True,
        }),
        action('downloadurl', {
            'UUID': ids['request'], 'WFURL': text('\ufffc', {'{0, 1}': ref('url', 'URL')}),
            'WFHTTPMethod': 'POST', 'WFHTTPBodyType': 'JSON',
            'WFHTTPHeaders': dictionary([('Authorization', text('Bearer \ufffc', {'{7, 1}': ref('key', 'Text')}))]),
            'WFJSONValues': dictionary([('text', text('\ufffc', {'{0, 1}': ref('input', 'Provided Input')}))]),
        }),
        action('getvalueforkey', {'UUID': ids['message'], 'WFInput': token('request', 'Contents of URL'), 'WFDictionaryKey': 'message', 'WFGetDictionaryValueType': 'Value'}),
        action('showresult', {'Text': text('\ufffc', {'{0, 1}': ref('message', 'Dictionary Value')})}),
    ],
}
if '--configured' in sys.argv:
    secrets = json.loads((root / '.data/cloudflare-secrets.json').read_text())
    url = json.loads((root / '.data/hosting.json').read_text())['url']
    workflow['WFWorkflowActions'][0]['WFWorkflowActionParameters']['WFTextActionText'] = secrets['CAPTURE_TOKEN']
    workflow['WFWorkflowActions'][1]['WFWorkflowActionParameters']['WFURLActionURL'] = url + '/api/thoughts'
    workflow['WFWorkflowImportQuestions'] = []
    path = root / '.data' / 'Add a thought.private.unsigned.shortcut'
else:
    path = root / 'shortcut' / 'Add a thought.unsigned.shortcut'
path.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_XML))
if '--configured' in sys.argv:
    path.chmod(0o600)
print(path)
