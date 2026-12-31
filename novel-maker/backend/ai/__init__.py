"""Select the engine independently of the amount of story context it receives."""
from dataclasses import dataclass
from typing import Callable, Protocol

from backend import directions, truths


class Assistant(Protocol):
    def __call__(self, prompt: str, *, image: bytes = None) -> str: ...


@dataclass(frozen=True)
class Engines:
    assistant: Assistant
    writer: Callable[[str], str]

    def story(self, db, route, mode, prompt):
        writing = is_writing(route, mode)
        if route.startswith("/consult/"):
            scope = "consult"
        elif route == "/draft/chat" or writing:
            scope = "writing"
        elif route.startswith(("/structure/", "/analysis/")) or route in ("/outline/suggest", "/outline/preview"):
            scope = "planning"
        else:
            raise ValueError("AIの用途が未登録です。")
        generate = self.writer if writing else self.assistant
        if writing:
            from backend import feedback
            prompt = feedback.guidance(db) + prompt
        return generate(guidance(truths.canon(db), directions.context(db, scope)) + prompt)


def is_writing(route, mode):
    return (route == "/outline/write"
            or (route == "/outline/preview" and mode == "opening")
            or (route == "/draft/chat" and mode == "revise"))


def guidance(canon, plans):
    return truths.guidance(canon) + directions.guidance(plans)
