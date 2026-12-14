<?php

namespace App\Entity;

class Order
{
    public function __construct(private string $reference = '')
    {
    }

    public function getReference(): string
    {
        return $this->reference;
    }
}
