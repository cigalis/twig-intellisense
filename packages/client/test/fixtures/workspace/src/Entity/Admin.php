<?php

namespace App\Entity;

class Admin
{
    public string $email = '';

    /** @return string[] */
    public function getPermissions(): array
    {
        return [];
    }
}
