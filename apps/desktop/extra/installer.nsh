!macro customInit
  ${If} ${isUpdated}
    SetAutoClose true
  ${EndIf}
!macroend

!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} ${isUpdated}
      # The built-in init already read the existing install path and scope.
      ${If} $installMode == "all"
        StrCpy $isForceMachineInstall "1"
      ${Else}
        StrCpy $isForceCurrentInstall "1"
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro customPageAfterChangeDir
  !ifdef MUI_PAGE_CUSTOMFUNCTION_PRE
    !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  !endif
  !define MUI_PAGE_CUSTOMFUNCTION_PRE AuraMixProgressPre
  Function AuraMixProgressPre
    !ifdef allowToChangeInstallationDirectory
      ${IfNot} ${isUpdated}
        Call instFilesPre
      ${EndIf}
    !endif
  FunctionEnd
!macroend

!macro customFinishPage
  !insertmacro skipPageIfUpdated
  !ifndef HIDE_RUN_AFTER_FINISH
    Function StartAuraMixAfterInstall
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
    FunctionEnd
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartAuraMixAfterInstall"
  !endif
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customInstall
  ${If} ${isUpdated}
  ${AndIf} ${isForceRun}
  ${AndIfNot} ${Silent}
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
  ${EndIf}
!macroend
