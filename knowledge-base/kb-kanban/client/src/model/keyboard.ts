/** 输入框的提交键判断，单独成函数便于测试输入法组合输入的情况。 */
export function isSubmitEnter(key: string, isComposing: boolean, keyCode: number): boolean {
  return key === 'Enter' && !isComposing && keyCode !== 229
}
