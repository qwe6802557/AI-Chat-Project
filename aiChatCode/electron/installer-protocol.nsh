; Windows NSIS 安装与卸载阶段自动维护 erjcode:// 自定义协议注册表项
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\erjcode" "" "URL:ERJ Code Protocol"
  WriteRegStr SHELL_CONTEXT "Software\Classes\erjcode" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\erjcode\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\erjcode\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\erjcode"
!macroend
