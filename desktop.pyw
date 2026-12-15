import sys, time, subprocess, urllib.request, json
from pathlib import Path
import tkinter as tk
from tkinter import messagebox
ROOT=Path(__file__).resolve().parent
URL='http://127.0.0.1:8765'
def online():
    try:
        with urllib.request.urlopen(URL+'/config',timeout=2) as r:
            config = json.load(r)
            return 4 if '_revision' in config else 3 if 'mode' in config else 0
    except Exception: return False
def error(msg):
    r=tk.Tk(); r.withdraw(); messagebox.showerror('Sky Studio Desktop',msg); r.destroy()
def main():
    if not (ROOT/'server.py').exists():
        return error('Copie os arquivos para a pasta que contém server.py.')
    try: import webview
    except ImportError: return error('Execute instalar.bat primeiro.')
    version = online()
    if version == 3:
        return error('Feche o servidor anterior do Sky Monitor e abra o Sky Studio novamente.')
    if not version:
        python=Path(sys.executable).with_name('pythonw.exe')
        if not python.exists(): python=Path(sys.executable)
        subprocess.Popen([str(python),str(ROOT/'servidor.pyw')],cwd=ROOT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        for _ in range(25):
            if online(): break
            time.sleep(.5)
        else: return error('Servidor indisponível. Confira sky-server.log na pasta do Sky Monitor.')
    webview.create_window('Sky Studio 4.0',URL+'/editor',width=1380,height=900,min_size=(850,600))
    webview.start(gui='edgechromium',private_mode=False,storage_path=str(ROOT/'desktop-profile'))
if __name__=='__main__':
    try: main()
    except Exception as e: error(str(e))
