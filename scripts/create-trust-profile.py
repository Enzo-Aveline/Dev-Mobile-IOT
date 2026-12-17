#!/usr/bin/env python3
"""Publish only the public HTTPS CA through the local Expo development server."""
import pathlib
import plistlib
import uuid
import hashlib
cert = pathlib.Path('.security/public/https-ca.cer').read_bytes()
uid = str(uuid.uuid5(uuid.NAMESPACE_URL, hashlib.sha256(cert).hexdigest())).upper()
profile = {
    'PayloadContent': [{
        'PayloadCertificateFileName': 'SmartRoom-HTTPS.cer', 'PayloadContent': cert,
        'PayloadDescription': 'Autorité HTTPS locale de votre installation SmartRoom',
        'PayloadDisplayName': 'SmartRoom HTTPS Root', 'PayloadIdentifier': 'fr.smartroom.root.' + uid,
        'PayloadType': 'com.apple.security.root', 'PayloadUUID': uid, 'PayloadVersion': 1,
    }],
    'PayloadDisplayName': 'SmartRoom — HTTPS local',
    'PayloadDescription': 'Autorité de confiance pour les services SmartRoom locaux.',
    'PayloadIdentifier': 'fr.smartroom.trust.' + uid, 'PayloadRemovalDisallowed': False,
    'PayloadType': 'Configuration', 'PayloadUUID': str(uuid.uuid5(uuid.NAMESPACE_URL, uid)).upper(), 'PayloadVersion': 1,
}
public = pathlib.Path('mobile/public')
public.mkdir(exist_ok=True)
(public / 'smartroom.mobileconfig').write_bytes(plistlib.dumps(profile))
(public / 'smartroom-https-ca.cer').write_bytes(cert)
