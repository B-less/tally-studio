using System.IO;
using System.Text.Json;

namespace Tally.Desktop;

internal record Project(int Version,bool Camera,string FilePath,string Program)
{
    internal static readonly string Recovery=Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Tally Studio","Phase1","recovery.json");
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){WriteIndented=true};
    internal static Project Capture(Reply state)=>new(1,state.Camera.State!="closed",state.FilePath,state.Program);
    internal static Project Read(string path)
    {
        if(new FileInfo(path).Length>65536)throw new InvalidDataException("Project file is too large.");
        var project=JsonSerializer.Deserialize<Project>(File.ReadAllBytes(path),Json);
        if(project is not {Version:1} || project.FilePath==null ||
            project.Program is not ("camera" or "file" or "black") ||
            (project.Program=="camera"&&!project.Camera)||
            (project.Program=="file"&&project.FilePath==""))
            throw new InvalidDataException("Unsupported or inconsistent Phase 1 project.");
        if(project.FilePath!="" &&
           (project.FilePath.Length>3000 || !Path.IsPathFullyQualified(project.FilePath) ||
            project.FilePath[1]!=':' || project.FilePath.Contains('\0')))
            throw new InvalidDataException("Project requires a local video path.");
        return project;
    }
    internal void Write(string path)
    {
        string dir=Path.GetDirectoryName(path)!;
        Directory.CreateDirectory(dir);
        var temp=Path.Combine(dir,Guid.NewGuid().ToString("N")+".tmp");
        try {
            using (var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            {
                JsonSerializer.Serialize(stream,this,Json);
                stream.Flush(true);
            }
            if(File.Exists(path)) File.Replace(temp,path,path+".bak",true);
            else File.Move(temp,path);
        }
        finally { if(File.Exists(temp)) File.Delete(temp); }
    }
}
