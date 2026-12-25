/** One identity per seat, retained on the roof, in the lift and around the square. */
export const passengers = [
  {
    name: "Nell", hello: "Hold still a second. I’m drawing the shape the roofs make around you.",
    topics: ["What caught your eye?", "Why draw it?", "Did you find his view?"],
    replies: ["That skinny slice of sky between the towers. It disappears if I take one step left.", "My dad drew this block on a napkin. I’m trying to find where he stood.", "Down here! See the crooked cornice? Dad got even the missing corner right."],
  },
  {
    name: "Tomas", hello: "I promised my sister a paper. She says a screenshot doesn’t count.",
    topics: ["What’s in the paper?", "Will you keep a copy?", "Did her name make it?"],
    replies: ["Her daughter finished a race. Her name’s in tiny print on the back page.", "Two copies. One for the fridge, one she can spill breakfast on.", "There. Third line up. They even got the accent over her name."],
  },
  {
    name: "June", hello: "Can you smell flowers up here? No? Must be thinking ahead.",
    topics: ["Who are they for?", "Which flowers?", "Find anything good?"],
    replies: ["The woman downstairs fed my cat for a week. He still likes her better.", "Something with a smell. She takes her tea by an open window.", "Those little white ones. I could smell them before I saw the bucket."],
  },
  {
    name: "Ellis", hello: "Hear that? With the rotor stopped, you can pick out individual horns.",
    topics: ["What are you listening for?", "Do you collect sounds?", "How’s the recording?"],
    replies: ["A crosswalk chirp. From up here it sounds like a bird with impeccable timing.", "I send my brother ten seconds of a street. He tries to guess the corner.", "Got the chirp, a bus door, and somebody yelling for Fran. He’ll get this one."],
  },
  {
    name: "Priya", hello: "I’ve got a matinee call and exactly one shoe I trust on a wet stage.",
    topics: ["What’s your job today?", "Nervous?", "Any news at the theatre?"],
    replies: ["Understudy. I pack for the lead and usually end up moving a chair.", "My first line is just a name. Funny how many ways there are to say it.", "They want me at the door at half past. Glad I brought the other shoes."],
  },
  {
    name: "Rafa", hello: "I owe Mara for a coffee. I’ve had the exact change in my pocket all morning.",
    topics: ["How did that happen?", "Same order today?", "Did you catch Mara?"],
    replies: ["First day on the block, empty wallet. She slid the cup over anyway.", "Two short ones. I’m finally buying her one too.", "She saw the coins and put out two saucers. Didn’t have to say a word."],
  },
] as const;
