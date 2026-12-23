; Fast Chat per-user offline installer (NSIS 3, LZMA solid).
; Built on Linux with `makensis` (Debian/Fedora package) or on Windows.
; Run from clients/rune after `rune bundle --format win-dir`:
;   makensis scripts/installer-windows.nsi
; Optional defines: /DOUTFILE=... /DAPPDIR=... /DVERSION=...
!ifndef OUTFILE
  !define OUTFILE "target/bundle/chat-rune-windows-x86_64-nsis-setup.exe"
!endif
!ifndef APPDIR
  !define APPDIR "target/bundle/chat-rune-windows-x86_64"
!endif
!ifndef VERSION
  !define VERSION "0.0.1"
!endif

Unicode True
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define APP_NAME "Fast Chat"
!define APP_ID "dev.fastchat.rune"
!define APP_EXE "chat-rune.exe"
!define APP_PUBLISHER "Fast Chat"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

Name "${APP_NAME}"
Caption "${APP_NAME} ${VERSION} Setup"
OutFile "${OUTFILE}"
!ifndef ICONPATH
  !define ICONPATH "assets/icons/fastchat.ico"
!endif
Icon "${ICONPATH}"
UninstallIcon "${ICONPATH}"
InstallDir "$LOCALAPPDATA\Programs\Fast Chat"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}.0"
VIAddVersionKey /LANG=1033 "FileDescription" "${APP_NAME} Setup"
VIAddVersionKey /LANG=1033 "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "${APP_PUBLISHER}"

!include "MUI2.nsh"
!define MUI_ICON "${ICONPATH}"
!define MUI_UNICON "${ICONPATH}"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Fast Chat" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  ; win-dir layout from `rune bundle --format win-dir` (exe + Assets + licenses).
  File /r "${APPDIR}/*.*"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1

  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\uninstall.exe"

  ; `fastchat://` deep links (OIDC loopback callback, etc.).
  WriteRegStr HKCU "Software\Classes\fastchat" "" "URL:Fast Chat Protocol"
  WriteRegStr HKCU "Software\Classes\fastchat" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\fastchat\shell\open\command" "" '"$INSTDIR\${APP_EXE}" "%1"'
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\Classes\fastchat"
SectionEnd
