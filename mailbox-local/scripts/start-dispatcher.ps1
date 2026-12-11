# Start the mailbox dispatcher (no keys used). Log: data/dispatcher.log (overwritten at each start).
# All recipients are Orca chats (data/chat-targets.json), so this may run outside an Orca terminal.
$dir = Split-Path $PSScriptRoot -Parent
$env:MAILBOX_ANYONE_TO = 'ANT'   # duty worker for anyone-addressed requests (owner OK 2026-12-09)
$env:MAILBOX_RING = '0'   # wake-up ringing paused until the owner OKs HACHI in chat (remove this line to resume)
Start-Process -FilePath 'C:\Program Files\nodejs\node.exe' -ArgumentList '--disable-warning=ExperimentalWarning','src\dispatcher.mjs' -WorkingDirectory $dir -RedirectStandardError (Join-Path $dir 'data\dispatcher.log') -NoNewWindow -Wait
