[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ServiceAccount,
    [string[]]$SecretPath = @(),
    [string]$SecretDirectory,
    [string]$LogDirectory
)
$ErrorActionPreference = 'Stop'
$serviceSid = ([System.Security.Principal.NTAccount]::new($ServiceAccount)).Translate([System.Security.Principal.SecurityIdentifier])
$systemSid = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$adminsSid = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
foreach ($path in $SecretPath) {
    $item = Get-Item -LiteralPath $path -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Sır yolu normal bir dosya olmalı.' }
    $acl = [System.Security.AccessControl.FileSecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($serviceSid, 'Read', 'Allow'))
    foreach ($sid in @($systemSid, $adminsSid)) { $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow')) }
    Set-Acl -LiteralPath $item.FullName -AclObject $acl
}
if ($SecretDirectory) {
    $item = Get-Item -LiteralPath $SecretDirectory -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Sır dizini normal bir dizin olmalı.' }
    $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $inherit = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($serviceSid, 'ReadAndExecute', $inherit, 'None', 'Allow'))
    foreach ($sid in @($systemSid, $adminsSid)) { $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, 'None', 'Allow')) }
    Set-Acl -LiteralPath $item.FullName -AclObject $acl
}
if ($LogDirectory) {
    $item = Get-Item -LiteralPath $LogDirectory -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Log yolu normal bir dizin olmalı.' }
    $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $inherit = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($serviceSid, 'Modify', $inherit, 'None', 'Allow'))
    foreach ($sid in @($systemSid, $adminsSid)) { $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, 'None', 'Allow')) }
    Set-Acl -LiteralPath $item.FullName -AclObject $acl
}
Write-Output 'Belirtilen sır dosyaları ve log dizini için erişim sınırlandı.'
