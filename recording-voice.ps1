param([string]$TextPath, [string]$OutputPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$synth = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]::new()
$voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Language -eq 'zh-CN' } | Select-Object -First 1
if (-not $voice) { throw 'Chinese speech voice unavailable' }
$synth.Voice = $voice
$operation = $synth.SynthesizeTextToStreamAsync([IO.File]::ReadAllText($TextPath))
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$streamType = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
$task = $asTask.MakeGenericMethod($streamType).Invoke($null, @($operation))
$stream = $task.GetAwaiter().GetResult()
$reader = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
$writer = [IO.File]::Create($OutputPath)
try { $reader.CopyTo($writer) } finally { $writer.Dispose(); $reader.Dispose(); $stream.Dispose(); $synth.Dispose() }
