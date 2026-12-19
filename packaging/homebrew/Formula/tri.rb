class Tri < Formula
  desc "Command-line client for Triathlon issues, cycles, inbox, docs, metrics, and MCP"
  homepage "https://github.com/roshan-c/triathlon"
  url "https://github.com/roshan-c/triathlon/releases/download/v4.1.0/tri.mjs"
  version "4.1.0"
  license "MIT"

  depends_on "node"

  def install
    libexec.install "tri.mjs"
    (bin/"tri").write <<~SH
      #!/bin/sh
      exec "#{Formula["node"].opt_bin}/node" "#{libexec}/tri.mjs" "$@"
    SH
    chmod 0755, bin/"tri"
  end

  test do
    assert_match "search", shell_output("#{bin}/tri --help")
  end
end
