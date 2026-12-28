/**
 * Verified COM300 wrappers whose dialogue lives in a local subroutine.
 * Share this allowlist across the Browser build and both KojoCache paths.
 * Other commands must not implicitly pull in whole helper libraries.
 */
export function expandCommandDialogueHelpers(charaNum: number, commandNo: number): boolean {
  return commandNo === 300 && (charaNum === 60 || charaNum === 62 || charaNum === 63 || charaNum === 108);
}
