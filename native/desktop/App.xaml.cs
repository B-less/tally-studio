using System.Windows;
namespace Tally.Desktop;
public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        if (e.Args.Contains("--self-test"))
        {
            // Exercise the compiled window and resources without activating any devices.
            try
            {
                var panel = new MainWindow();
                if (panel.Title != "Tally Studio") throw new InvalidOperationException();
                Shutdown(0);
            }
            catch (Exception ex)
            {
                System.Diagnostics.Trace.WriteLine(ex);
                Shutdown(1);
            }
            return;
        }
        MainWindow = new MainWindow();
        MainWindow.Show();
    }
}
