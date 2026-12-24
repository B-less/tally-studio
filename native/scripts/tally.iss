[Setup]
AppId=TallyStudio.Native.P2
AppName=Tally Studio 2
AppVersion=0.2.0
AppVerName=Tally Studio 2 0.2.0
VersionInfoVersion=0.2.0.0
DefaultDirName={localappdata}\Programs\TallyStudio-Native-P2
DefaultGroupName=Tally Studio 2
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir=..\out\Installer
OutputBaseFilename=TallyStudio-Phase2-Setup-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\Tally.Desktop.exe
CloseApplications=no
RestartApplications=no

[Files]
Source: "..\out\Phase2\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Tally Studio 2"; Filename: "{app}\Tally.Desktop.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Tally Studio 2"; Filename: "{app}\Tally.Desktop.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\Tally.Desktop.exe"; Description: "Open Tally Studio 2"; Flags: nowait postinstall skipifsilent
