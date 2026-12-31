param([int]$ProcId,[string]$Do)
Add-Type @"
using System;using System.Runtime.InteropServices;
public class W{
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h,out R r);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a,uint b,bool f);
 [DllImport("user32.dll")] public static extern bool SetKeyboardState(byte[] k);
 [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c,uint t);
 public struct R{public int l,t,r,b;}
}
"@
[void][W]::SetProcessDpiAwarenessContext([IntPtr](-4))
$p=Get-Process -Id $ProcId; if($p.Name -ne 'herdr-app'){throw 'not the test window'}
$h=$p.MainWindowHandle; $r=New-Object W+R; [void][W]::GetClientRect($h,[ref]$r); $s=[W]::GetDpiForWindow($h)/96.0
function L($x,$y){[IntPtr](([int]($y*$s) -shl 16) -bor ([int]($x*$s) -band 0xffff))}
foreach($c in $Do -split ';'){ $a=$c.Trim() -split ' ',2
 switch($a[0]){
  'info' {"client $($r.r)x$($r.b) scale $s handle $h"}
  'click' {$x,$y=$a[1] -split ','; $l=L ([double]$x) ([double]$y); [void][W]::PostMessage($h,0x200,[IntPtr]0,$l); Start-Sleep -m 120; [void][W]::PostMessage($h,0x201,[IntPtr]1,$l); Start-Sleep -m 60; [void][W]::PostMessage($h,0x202,[IntPtr]0,$l); Start-Sleep -m 250}
  'right' {$x,$y=$a[1] -split ','; $l=L ([double]$x) ([double]$y); [void][W]::PostMessage($h,0x200,[IntPtr]0,$l); Start-Sleep -m 120; [void][W]::PostMessage($h,0x204,[IntPtr]2,$l); Start-Sleep -m 60; [void][W]::PostMessage($h,0x205,[IntPtr]0,$l); Start-Sleep -m 250}
  'move' {$x,$y=$a[1] -split ','; [void][W]::PostMessage($h,0x200,[IntPtr]0,(L ([double]$x) ([double]$y))); Start-Sleep -m 150}
  'type' {foreach($ch in $a[1].ToCharArray()){[void][W]::PostMessage($h,0x102,[IntPtr][int]$ch,[IntPtr]1); Start-Sleep -m 25}}
  'wheel' {$x,$y,$d=$a[1] -split ','; $l=L ([double]$x) ([double]$y); [void][W]::PostMessage($h,0x20A,[IntPtr]([int]$d -shl 16),$l); Start-Sleep -m 250}
  'key' { # e.g. ctrl+shift+s (modifiers live only in that window's input state)
    $o=0;$t=[W]::GetWindowThreadProcessId($h,[ref]$o); $me=[W]::GetCurrentThreadId(); [void][W]::AttachThreadInput($me,$t,$true)
    $k=New-Object byte[] 256; $parts=$a[1] -split '\+'; $vk=[Convert]::ToInt32($parts[-1],16); $sys=$false
    foreach($m in $parts[0..($parts.Count-2)]){ if($parts.Count -gt 1){ $v=@{ctrl=0x11;shift=0x10;alt=0x12}[$m]; $k[$v]=0x80; if($m -eq 'alt'){$sys=$true} } }
    [void][W]::SetKeyboardState($k); $sc=[W]::MapVirtualKey($vk,0); $l=[int]1 -bor ($sc -shl 16); if($sys){$l=$l -bor 0x20000000}
    if($vk -in 0x21,0x22,0x25,0x26,0x27,0x28){$l=$l -bor 0x1000000}
    [void][W]::PostMessage($h,$(if($sys){0x104}else{0x100}),[IntPtr]$vk,[IntPtr]$l); Start-Sleep -m 150
    [void][W]::PostMessage($h,$(if($sys){0x105}else{0x101}),[IntPtr]$vk,[IntPtr]($l)); Start-Sleep -m 100
    [void][W]::SetKeyboardState((New-Object byte[] 256)); [void][W]::AttachThreadInput($me,$t,$false); Start-Sleep -m 200 }
  'sleep' {Start-Sleep -m ([int]$a[1])}
 }}
