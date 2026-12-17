!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\*\shell\RelayUpload"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\RelayUpload"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "RelayDrive"
!macroend
