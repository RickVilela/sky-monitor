"""Assina o .zip de uma versão antes de publicar no GitHub.

Uso (no PC de quem publica):
    .venv\\Scripts\\python.exe tools\\assinar_versao.py caminho\\sky-monitor-vX.zip

Gera caminho\\sky-monitor-vX.zip.sig. Publique os DOIS arquivos na versão do GitHub.
A chave privada fica em %USERPROFILE%\\.sky-monitor\\chave-de-assinatura.pem e NUNCA vai para o
repositório. Sem ela, ninguém (nem quem invadir a conta do GitHub) consegue publicar uma versão
que os programas instalados aceitem. Faça um backup dessa chave num lugar seguro.

Para criar a chave pela primeira vez:  tools\\assinar_versao.py --criar-chave
"""
import base64
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

KEY = Path.home() / '.sky-monitor' / 'chave-de-assinatura.pem'


def create_key():
    if KEY.exists():
        sys.exit(f'Já existe uma chave em {KEY}. Não vou sobrescrever.')
    KEY.parent.mkdir(parents=True, exist_ok=True)
    private = Ed25519PrivateKey.generate()
    KEY.write_bytes(private.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                          serialization.NoEncryption()))
    public = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    print(f'Chave privada criada em {KEY} (faça backup!).')
    print('Chave pública para colocar em updater.py (PUBLIC_KEY):')
    print(base64.b64encode(public).decode())


def sign(path):
    private = serialization.load_pem_private_key(KEY.read_bytes(), password=None)
    data = Path(path).read_bytes()
    signature = base64.b64encode(private.sign(data)).decode()
    target = Path(str(path) + '.sig')
    target.write_text(signature + '\n', encoding='ascii')
    print(f'Assinatura gravada em {target}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    if sys.argv[1] == '--criar-chave':
        create_key()
    else:
        sign(sys.argv[1])
