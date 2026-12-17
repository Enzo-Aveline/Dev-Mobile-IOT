"""Small POSIX USB serial helper; standard Python library only."""
import fcntl
import os
import select
import struct
import termios
import time
import tty
from contextlib import contextmanager

@contextmanager
def serial_port(port):
    fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
    previous = termios.tcgetattr(fd)
    try:
        fcntl.ioctl(fd, termios.TIOCEXCL)
        tty.setraw(fd)
        settings = termios.tcgetattr(fd)
        settings[4] = settings[5] = termios.B115200
        settings[2] |= termios.CLOCAL | termios.CREAD
        termios.tcsetattr(fd, termios.TCSANOW, settings)
        fcntl.ioctl(fd, termios.TIOCMBIS, struct.pack("I", termios.TIOCM_DTR | termios.TIOCM_RTS))
        yield fd
    finally:
        termios.tcsetattr(fd, termios.TCSANOW, previous)
        fcntl.ioctl(fd, termios.TIOCNXCL)
        os.close(fd)

def lines(fd, seconds):
    deadline = time.monotonic() + seconds
    buffer = b''
    while time.monotonic() < deadline:
        if select.select([fd], [], [], min(1, max(0, deadline - time.monotonic())))[0]:
            chunk = os.read(fd, 4096)
            if not chunk:
                raise RuntimeError('USB disconnected')
            buffer += chunk
            if len(buffer) > 32768:
                raise RuntimeError('Unexpected USB message size')
            while b'\n' in buffer:
                line, buffer = buffer.split(b'\n', 1)
                yield line.decode(errors='replace').strip()
