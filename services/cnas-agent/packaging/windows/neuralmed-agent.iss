; NeuralMed Agent — per-user Inno Setup installer (docs/cnas-agent-protocol.md §9.5).
;
; Build (build-setup.ps1 does this):
;   iscc /DAppVersion=0.2.0 /DSourceExe=C:\path\cnas-agent.exe /O<outdir> neuralmed-agent.iss
; Output: NeuralMed-Agent-{AppVersion}-setup.exe

#ifndef AppVersion
  #error Pass /DAppVersion=X.Y.Z
#endif
#ifndef SourceExe
  #error Pass /DSourceExe=<path to cnas-agent.exe>
#endif

#define AppName "NeuralMed Agent"
#define ExeName "cnas-agent.exe"
#define RunValue "NeuralMedAgent"

[Setup]
; Never change AppId: upgrades and the uninstaller entry are keyed on it.
AppId={{6F1C2A0E-7B3D-4E59-9C61-2D8A4B7E5F13}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=NeuralMed
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}
; Per-user: no admin rights, no UAC prompt.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\NeuralMed\Agent
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableWelcomePage=yes
UsePreviousAppDir=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputBaseFilename=NeuralMed-Agent-{#AppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\{#ExeName}
; The running agent is stopped in PrepareToInstall; no Restart Manager prompt.
CloseApplications=no
RestartApplications=no

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[InstallDelete]
; Left over by a self-update (§9.4: the running exe is renamed to *.old).
Type: files; Name: "{app}\{#ExeName}.old"

[Files]
Source: "{#SourceExe}"; DestDir: "{app}"; DestName: "{#ExeName}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#ExeName}"; WorkingDir: "{app}"

[Registry]
; Start at login. uninsdeletevalue removes it on uninstall.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#RunValue}"; ValueData: """{app}\{#ExeName}"""; Flags: uninsdeletevalue

[Run]
; No arguments = tray mode (§9.7). Also runs on /SILENT installs.
Filename: "{app}\{#ExeName}"; Description: "Pornește NeuralMed Agent"; WorkingDir: "{app}"; Flags: nowait postinstall

[UninstallDelete]
Type: files; Name: "{app}\{#ExeName}.old"
Type: dirifempty; Name: "{app}"
Type: dirifempty; Name: "{localappdata}\NeuralMed"

[Code]
procedure StopAgent();
var
  ResultCode: Integer;
begin
  // Stop the running agent so its exe can be replaced. taskkill only reaches
  // this user's processes without admin rights, which is what we want.
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM {#ExeName}', '', SW_HIDE,
    ewWaitUntilTerminated, ResultCode);
  Sleep(500);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopAgent();
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    StopAgent();
    // Belt and braces: the tray toggle may have rewritten the Run value.
    RegDeleteValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Run', '{#RunValue}');
  end;
end;
