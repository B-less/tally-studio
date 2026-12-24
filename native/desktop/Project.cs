using System.IO;
using System.Text.Json;

namespace Tally.Desktop;

internal record Project(int Version,bool Camera,string FilePath,string Program,Mix? Mix=null,string Stinger="")
{
    internal static readonly string Recovery=Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Tally Studio","Phase2","recovery.json");
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){WriteIndented=true};
    internal static Project Capture(Reply state)=>new(2,state.Camera.State!="closed",state.FilePath,state.Program,state.Mix,state.Stinger);
    internal static Project Read(string path)
    {
        if(new FileInfo(path).Length>262144)throw new InvalidDataException("Project file is too large.");
        var project=JsonSerializer.Deserialize<Project>(File.ReadAllBytes(path),Json);
        if(project is not {Version:1 or 2} || project.FilePath==null || project.Stinger==null ||
           project.Program is not ("camera" or "file" or "black" or "orbit" or "dusk") ||
           (project.Version==2&&project.Mix==null))
            throw new InvalidDataException("Unsupported or incomplete project.");
        foreach(string input in new[]{project.FilePath,project.Stinger})
            if(input!="" && (input.Length>3000||!Path.IsPathFullyQualified(input)||input[1]!=':'||
                input.AsSpan(2).Contains(':')||input.Any(char.IsControl)))
                throw new InvalidDataException("Choose local media files.");
        return project;
    }
    internal string Fingerprint()=>JsonSerializer.Serialize(this,Json);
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
