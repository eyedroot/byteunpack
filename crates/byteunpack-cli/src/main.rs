use byteunpack_core::{run_tool, RunOptions};
use clap::{Parser, Subcommand};
use std::io::{self, Read, Write};

#[derive(Parser)]
#[command(name = "byteunpack", version, about = "Local developer utilities")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    Run {
        tool: String,
        #[arg(long)]
        mode: Option<String>,
        #[arg(long)]
        secondary: Option<String>,
    },
}

fn main() {
    if let Err(error) = execute() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn execute() -> Result<(), Box<dyn std::error::Error>> {
    let Cli {
        command: Command::Run {
            tool,
            mode,
            secondary,
        },
    } = Cli::parse();
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let output = run_tool(&tool, &input, &RunOptions { mode, secondary })?;
    io::stdout().write_all(output.as_bytes())?;
    Ok(())
}
