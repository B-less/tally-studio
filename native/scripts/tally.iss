[Setup]
AppId=TallyStudio.Native.P1
AppName=Tally Studio Native
AppVersion=0.1.0
AppVerName=Tally Studio Native 0.1.0
VersionInfoVersion=0.1.0.0
DefaultDirName={localappdata}\Programs\TallyStudio-Native
DefaultGroupName=Tally Studio Native
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir=..\out\Installer
OutputBaseFilename=TallyStudio-Phase1-Setup-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\Tally.Desktop.exe
CloseApplications=no
RestartApplications=no

[Files]
Source: "..\out\Phase1\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Tally Studio Native"; Filename: "{app}\Tally.Desktop.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Tally Studio Native"; Filename: "{app}\Tally.Desktop.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\Tally.Desktop.exe"; Description: "Open Tally Studio Native"; Flags: nowait postinstall skipifsilent
